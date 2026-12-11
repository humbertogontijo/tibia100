/**
 * One shard's cron tick. The shard only fetches (its own 50 subrequests are what sharding is for);
 * the cycle is kept and folded by the ServerSaveStore Durable Object in the store Worker (../store):
 *  1. read the world list and hand it over (`foldList`), which answers with the pages to read:
 *     every world in this shard's share still down;
 *  2. read those pages and hand them over (`foldPages`).
 * Detection logic is in `@tibia100/tibiadata` (`src/watch.ts`).
 */
import {
  SERVER_SAVE_SHARDS,
  TIBIADATA_WORLDS_URL,
  parseWorldResponse,
  parseWorldsResponse,
  tibiadataWorldUrl,
  watchDate,
  type TickPlan,
  type WorldDetail,
  type WorldSnapshot,
} from '@tibia100/tibiadata'

/**
 * World-page reads per run. The free plan allows 50 subrequests; the world list takes one and, to
 * be safe, the two store calls are counted too. A shard owns ~45 worlds.
 */
export const PAGE_BUDGET = 47

/** What the shard calls on the store (ServerSaveStore's RPC methods). */
export type Store = {
  foldList(shard: number, snap: WorldSnapshot, nowIso: string, budget: number): Promise<TickPlan>
  foldPages(date: string, pages: WorldDetail[], nowIso: string): Promise<string>
}

const HEADERS = { accept: 'application/json', 'user-agent': 'Tibia100 server-save watcher' }

export async function fetchSnapshot(): Promise<WorldSnapshot> {
  const res = await fetch(TIBIADATA_WORLDS_URL, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  return parseWorldsResponse(await res.json())
}

export async function fetchWorld(name: string): Promise<WorldDetail> {
  const res = await fetch(tibiadataWorldUrl(name), { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  return parseWorldResponse(await res.json())
}

export async function tick(
  store: Store,
  shard: number,
  now = new Date(),
  snapshot: () => Promise<WorldSnapshot> = fetchSnapshot,
  world: (name: string) => Promise<WorldDetail> = fetchWorld,
): Promise<string> {
  if (!Number.isInteger(shard) || shard < 0 || shard >= SERVER_SAVE_SHARDS) throw new Error(`bad SHARD ${shard}`)
  // Outside the window, don't wake anything up.
  if (!watchDate(now)) return 'outside window'
  const plan = await store.foldList(shard, await snapshot(), now.toISOString(), PAGE_BUDGET)
  if ('done' in plan) return plan.done
  const pages = await Promise.allSettled(plan.read.map(world))
  const read = pages.flatMap((p) => (p.status === 'fulfilled' ? [p.value] : []))
  const failed = pages.length - read.length
  const line = await store.foldPages(plan.date, read, now.toISOString())
  return `${line}; ${pages.length} pages read${failed ? ` (${failed} failed)` : ''}`
}
