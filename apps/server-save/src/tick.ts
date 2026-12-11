/**
 * One shard's cron tick: fold the latest TibiaData world list, and the page of every world in this
 * shard's share that is still down, into the shard's part of today's cycle. Detection logic is in
 * `@tibia100/tibiadata` (`src/watch.ts`).
 */
import {
  DEADLINE_MS,
  SERVER_SAVE_SHARDS,
  SETTLE_MS,
  TIBIADATA_WORLDS_URL,
  cycleKey,
  detailCandidates,
  isSettled,
  newCycle,
  observe,
  observeWorld,
  parseWorldResponse,
  parseWorldsResponse,
  shardWorlds,
  tibiadataWorldUrl,
  watchDate,
  type ServerSaveCycle,
  type WorldDetail,
  type WorldSnapshot,
} from '@tibia100/tibiadata'

const MIN = 60_000
/** World-page reads per run: the free plan allows 50 subrequests, the world list takes one. */
export const PAGE_BUDGET = 48
const HISTORY_DAYS = 90

export type ShardEnv = { SERVER_SAVE: KVNamespace; SHARD: string }

const HEADERS = { accept: 'application/json', 'user-agent': 'Tibia100 server-save watcher' }

async function fetchSnapshot(): Promise<WorldSnapshot> {
  const res = await fetch(TIBIADATA_WORLDS_URL, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  return parseWorldsResponse(await res.json())
}

async function fetchWorld(name: string): Promise<WorldDetail> {
  const res = await fetch(tibiadataWorldUrl(name), { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  return parseWorldResponse(await res.json())
}

export async function tick(
  env: Pick<ShardEnv, 'SERVER_SAVE'>,
  shard: number,
  now = new Date(),
  snapshot = fetchSnapshot,
  world: (name: string) => Promise<WorldDetail> = fetchWorld,
): Promise<string> {
  if (!Number.isInteger(shard) || shard < 0 || shard >= SERVER_SAVE_SHARDS) throw new Error(`bad SHARD ${shard}`)
  const date = watchDate(now)
  if (!date) return 'outside window'
  const key = cycleKey(date, shard)
  const prior = await env.SERVER_SAVE.get<ServerSaveCycle>(key, 'json')
  if (prior?.complete) return `${date} complete`
  const cycle = prior ?? newCycle(date, now)
  const all = await snapshot()
  const mine = shardWorlds(
    all.worlds.map((w) => w.name),
    shard,
  )
  // A world that moved to the other shard (the list changed) is that shard's now.
  for (const name of Object.keys(cycle.worlds)) if (!mine.has(name)) delete cycle.worlds[name]
  const booted = observe(cycle, { ...all, worlds: all.worlds.filter((w) => mine.has(w.name)) })
  // The list calls an empty world offline and lags the world's own page: read the page of every world still down.
  const checks = detailCandidates(cycle, PAGE_BUDGET)
  const details = await Promise.allSettled(checks.map(world))
  for (const d of details) if (d.status === 'fulfilled' && observeWorld(cycle, d.value)) booted.push(d.value.name)
  const pastDeadline = now.getTime() >= Date.parse(cycle.serverSaveAt) + DEADLINE_MS - MIN
  if (isSettled(cycle, now, SETTLE_MS) || pastDeadline) cycle.complete = true
  await env.SERVER_SAVE.put(key, JSON.stringify(cycle), { expirationTtl: HISTORY_DAYS * 24 * 3600 })
  const offline = Object.values(cycle.worlds).filter((r) => r.offlineAt && !r.bootedAt).length
  const failed = details.filter((d) => d.status === 'rejected').length
  const read = checks.length ? `; ${checks.length} world pages read${failed ? ` (${failed} failed)` : ''}` : ''
  return `${date}: ${booted.length ? `booted ${booted.join(', ')}; ` : ''}${offline} offline${read}${cycle.complete ? ', complete' : ''}`
}
