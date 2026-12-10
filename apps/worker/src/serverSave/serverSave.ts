/**
 * Server-save boot times, recorded by the Worker's cron (every minute around server save) and
 * served to the site. Replaces the GitHub Actions watcher: no long-lived runner, no missed runs,
 * no bot commits. Detection logic is the shared `@tibia100/server-save` module.
 *
 * KV keeps one cycle per Berlin date (`cycle:<YYYY-MM-DD>`) for HISTORY_DAYS.
 */
import {
  TIBIADATA_WORLDS_URL,
  berlinDate,
  detailCandidates,
  isSettled,
  newCycle,
  observe,
  observeWorld,
  parseWorldResponse,
  parseWorldsResponse,
  serverSaveAt,
  tibiadataWorldUrl,
  type ServerSaveCycle,
  type WorldDetail,
} from '@tibia100/tibiadata'
import { json } from '../http'

const MIN = 60_000
/** Start watching this long before SS. */
export const LEAD_MS = 5 * MIN
/** Don't declare done before this, so slow worlds that still read "online" can flip. */
export const SETTLE_MS = 15 * MIN
/** Stop watching this long after SS, whatever is still offline. */
export const DEADLINE_MS = 90 * MIN
/**
 * World-detail reads per tick. The Worker allows 50 subrequests per invocation; the list takes one.
 */
export const DETAIL_BUDGET = 40
const HISTORY_DAYS = 90
const DAY = 24 * 3_600_000

export type ServerSaveEnv = { SERVER_SAVE: KVNamespace }

const key = (date: string) => `cycle:${date}`

/** The server-save date being watched at `now`, or null outside the watch window. */
export function watchDate(now: Date): string | null {
  const date = berlinDate(now)
  const ss = serverSaveAt(date).getTime()
  const t = now.getTime()
  return t >= ss - LEAD_MS && t <= ss + DEADLINE_MS ? date : null
}

/** The date whose cycle the site should see at `now`: today's once its window opened, else yesterday's. */
export function currentDate(now: Date): string {
  const today = berlinDate(now)
  if (now.getTime() >= serverSaveAt(today).getTime() - LEAD_MS) return today
  return berlinDate(new Date(serverSaveAt(today).getTime() - DAY))
}

export async function readCycle(env: ServerSaveEnv, date: string): Promise<ServerSaveCycle | null> {
  return env.SERVER_SAVE.get<ServerSaveCycle>(key(date), 'json')
}

async function fetchSnapshot() {
  const res = await fetch(TIBIADATA_WORLDS_URL, {
    headers: { accept: 'application/json', 'user-agent': 'Tibia100 server-save watcher' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  return parseWorldsResponse(await res.json())
}

async function fetchWorld(name: string): Promise<WorldDetail> {
  const res = await fetch(tibiadataWorldUrl(name), {
    headers: { accept: 'application/json', 'user-agent': 'Tibia100 server-save watcher' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  return parseWorldResponse(await res.json())
}

/**
 * One cron tick: fold the latest TibiaData snapshot into today's cycle. Writes KV only when
 * TibiaData has a new snapshot (it refreshes about once a minute) or the cycle completes.
 */
export async function tick(
  env: ServerSaveEnv,
  now = new Date(),
  snapshot = fetchSnapshot,
  world: (name: string) => Promise<WorldDetail> = fetchWorld,
): Promise<string> {
  const date = watchDate(now)
  if (!date) return 'outside window'
  const prior = await readCycle(env, date)
  if (prior?.complete) return `${date} complete`
  const cycle = prior ?? newCycle(date, now)
  const before = cycle.updatedAt
  const snap = await snapshot()
  const booted = observe(cycle, snap)
  // Nearly empty worlds read offline in the list until a player logs in: ask their own page.
  const checks = detailCandidates(cycle, DETAIL_BUDGET)
  const details = await Promise.allSettled(checks.map(world))
  for (const d of details) if (d.status === 'fulfilled' && observeWorld(cycle, d.value)) booted.push(d.value.name)
  const pastDeadline = now.getTime() >= Date.parse(cycle.serverSaveAt) + DEADLINE_MS - MIN
  if (isSettled(cycle, now, SETTLE_MS) || pastDeadline) cycle.complete = true
  if (prior && cycle.updatedAt === before && checks.length === 0 && !cycle.complete) return `${date} no new snapshot`
  await env.SERVER_SAVE.put(key(date), JSON.stringify(cycle), { expirationTtl: HISTORY_DAYS * 24 * 3600 })
  const offline = Object.values(cycle.worlds).filter((r) => r.offlineAt && !r.bootedAt).length
  const failed = details.filter((d) => d.status === 'rejected').length
  const checked = checks.length ? `; ${checks.length} world pages read${failed ? ` (${failed} failed)` : ''}` : ''
  return `${date}: ${booted.length ? `booted ${booted.join(', ')}; ` : ''}${offline} offline${checked}${cycle.complete ? ', complete' : ''}`
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Public, read-only: any origin may read boot times. */
export async function serveServerSave(request: Request, url: URL, env: ServerSaveEnv): Promise<Response> {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET' } })
  if (request.method !== 'GET') return json(405, { error: 'GET only' }, headers)
  const name = url.pathname.slice('/server-save/'.length)
  let date: string
  if (name === 'latest') date = currentDate(new Date())
  else if (DATE.test(name)) date = name
  else return json(404, { error: 'unknown path' }, headers)
  let cycle = await readCycle(env, date)
  // Before today's first tick wrote anything, `latest` is still yesterday's cycle.
  if (!cycle && name === 'latest') cycle = await readCycle(env, new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10))
  return cycle ? json(200, cycle, headers) : json(404, { error: 'no cycle recorded' }, headers)
}
