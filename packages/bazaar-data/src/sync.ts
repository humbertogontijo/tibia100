import { fetchAuctionFact, iterMissingHistoryHits } from './fetch.ts'
import { TibiaHttp } from './http_client.ts'
import type { AuctionFact } from './models.ts'
import { rebuildRarityStats } from './stats.ts'
import { knownAuctionIds, loadState, saveState, writeFacts } from './store.ts'

function persist(facts: AuctionFact[], known: Set<number>) {
  if (facts.length) {
    writeFacts(facts)
    facts.length = 0
  }
  const rebuilt = rebuildRarityStats()
  const state = {
    known_auction_ids: rebuilt.known_auction_ids,
    max_end_date: rebuilt.max_end,
    min_end_date: rebuilt.min_end,
    population_n: rebuilt.population_n,
  }
  saveState(state)
  known.clear()
  for (const x of rebuilt.known_auction_ids) known.add(x)
  return rebuilt
}

export type SyncOptions = {
  floorDate?: string | null
  maxPages?: number | null
  maxDetails?: number | null
  stopAfterKnown?: number
  flushEvery?: number
}

export async function sync(options: SyncOptions = {}): Promise<{
  fetched: number
  population_n: number
  min_end: string | null
  max_end: string | null
  rarity_rows: number
}> {
  const floor_date = options.floorDate ?? null
  const max_pages = options.maxPages ?? null
  const max_details = options.maxDetails ?? null
  const stop_after_known = options.stopAfterKnown ?? 75
  const flush_every = options.flushEvery ?? 25

  const state = loadState()
  const known = knownAuctionIds(state)
  console.log(
    `[sync] known_auctions=${known.size} ` +
      `floor=${floor_date ?? 'none (full catch-up)'} ` +
      `stop_after_known=${stop_after_known}`,
  )

  const pending: AuctionFact[] = []
  let fetched = 0
  let attempted = 0

  const http = new TibiaHttp()
  try {
    for await (const hit of iterMissingHistoryHits(http, {
      knownIds: known,
      maxPages: max_pages,
      stopAfterKnown: stop_after_known,
      floorDate: floor_date,
    })) {
      if (max_details !== null && attempted >= max_details) {
        console.log(`[sync] hit max_details=${max_details}`)
        break
      }
      attempted += 1
      try {
        const fact = await fetchAuctionFact(http, hit.auction_id)
        if (!fact) {
          console.log(`[sync] skip empty auction_id=${hit.auction_id}`)
          continue
        }
        pending.push(fact)
        known.add(fact.auction_id)
        fetched += 1
        console.log(
          `[sync] detail ${fetched} id=${fact.auction_id} ` +
            `end=${fact.auction_end_date} name=${fact.character_name} ` +
            `achievements=${fact.achievement_ids.length} mounts=${fact.mount_ids.length}`,
        )
        if (flush_every > 0 && pending.length >= flush_every) {
          const rebuilt = persist(pending, known)
          console.log(
            `[sync] flushed population=${rebuilt.population_n} rarity_rows=${rebuilt.rarity_rows}`,
          )
        }
      } catch (exc) {
        console.log(`[sync] detail failed auction_id=${hit.auction_id}: ${exc}`)
      }
    }
  } finally {
    await http.close()
  }

  const rebuilt = persist(pending, known)
  return {
    fetched,
    population_n: rebuilt.population_n,
    min_end: rebuilt.min_end,
    max_end: rebuilt.max_end,
    rarity_rows: rebuilt.rarity_rows,
  }
}