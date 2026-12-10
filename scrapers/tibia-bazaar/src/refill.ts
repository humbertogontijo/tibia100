/**
 * Upgrade stored facts that are incomplete (no `details`, or `unknown_metrics`) to the current
 * fact format, newest auction first, for about one request each (see `refillAuction`).
 *
 * Cancelled auctions are refilled too (the page still shows the character). A page tibia.com no
 * longer serves keeps its stored fact as it is.
 *
 * The sync runs this first (see `sync`), so it rarely needs running on its own. Same per-IP budget
 * as the sync, and both write `state.json` and the fact partitions, so never run both at once.
 * Stopping (Ctrl-C) keeps everything refilled so far; the next run picks up the rest.
 */
import { refillAuction } from './fetch.ts'
import { TibiaHttp } from './http_client.ts'
import type { AuctionFact } from './models.ts'
import { rebuildRarityStats } from './stats.ts'
import { loadState, rangesToSet, refillCandidates, saveState, setToRanges, writeFacts } from './store.ts'

export type RefillOptions = {
  /** Stop after asking for this many auctions. */
  maxIds?: number | null
  /** Request ceiling per second; the client backs off below it on 429s. */
  rate?: number
  /** Write facts + state every N refilled auctions. */
  flushEvery?: number
  /** Stop asking at this time (ms since epoch); the rest waits for the next run. */
  deadline?: number | null
  /** Rebuild rarity stats at the end (the sync turns this off and rebuilds once itself). */
  rebuildStats?: boolean
}

export type RefillResult = {
  asked: number
  refilled: number
  /** Item counts stored for the first page only (`details_partial`). */
  items_page1: number
  /** Of `refilled`, auctions whose page says cancelled. */
  cancelled: number
  /** Pages tibia.com no longer serves; stored facts kept. */
  unavailable: number
  running: number
  failed: number
  remaining: number
  /** Stopped by Ctrl-C before the end. */
  stopped: boolean
  /** `null` when stats weren't rebuilt. */
  population_n: number | null
}

const fmtDuration = (s: number) => {
  if (!Number.isFinite(s)) return '?'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d ? `${d}d${h}h` : h ? `${h}h${m}m` : `${m}m`
}

export async function refill(options: RefillOptions = {}): Promise<RefillResult> {
  const state = loadState()
  const flushEvery = options.flushEvery ?? 100
  const maxIds = options.maxIds ?? null
  const unavailable = rangesToSet(state.refill_unavailable)
  const todo = (await refillCandidates()).filter((f) => !unavailable.has(f.auction_id))

  const http = new TibiaHttp({ rate: options.rate })
  console.log(
    `[refill] ${todo.length.toLocaleString()} incomplete facts to refill` +
      (unavailable.size ? ` (${unavailable.size} skipped: no longer served)` : '') +
      ` · ceiling ${http.maxRate}/s`,
  )

  let stopping = false
  const onSignal = () => {
    if (stopping) process.exit(130)
    stopping = true
    console.log('\n[refill] stopping after the current auction (Ctrl-C again to quit immediately)…')
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  const pending: AuctionFact[] = []
  const counts = { asked: 0, refilled: 0, items_page1: 0, cancelled: 0, unavailable: 0, running: 0, failed: 0 }
  const saveProgress = async () => {
    if (pending.length) {
      await writeFacts(pending)
      pending.length = 0
    }
    // Re-read so a field another command changed meanwhile isn't overwritten with a stale copy.
    saveState({ ...loadState(), refill_unavailable: setToRanges(unavailable) })
  }

  const t0 = performance.now()
  let lastLog = 0
  try {
    for (const prev of todo) {
      if (stopping) break
      if (maxIds !== null && counts.asked >= maxIds) break
      if (options.deadline != null && Date.now() >= options.deadline) {
        console.log('[refill] time budget used up; the next run carries on')
        break
      }
      counts.asked++
      const id = prev.auction_id
      try {
        const out = await refillAuction(http, prev)
        switch (out.kind) {
          case 'fact':
            pending.push(out.fact)
            counts.refilled++
            if (out.fact.details_partial?.length) counts.items_page1++
            if (out.fact.cancelled) counts.cancelled++
            break
          case 'dead':
            unavailable.add(id)
            counts.unavailable++
            console.log(`[refill] auction ${id}: tibia.com no longer serves it; keeping the stored fact`)
            break
          case 'running':
            counts.running++
            console.log(`[refill] auction ${id}: page says it is still running; skipped`)
            break
        }
      } catch (exc) {
        counts.failed++
        console.log(`[refill] auction ${id} failed: ${exc}`)
      }

      if (pending.length >= flushEvery) await saveProgress()
      const elapsed = (performance.now() - t0) / 1000
      if (elapsed - lastLog >= 30) {
        lastLog = elapsed
        const perS = counts.asked / elapsed
        console.log(
          `[refill] id ${id} · asked ${counts.asked.toLocaleString()}/${todo.length.toLocaleString()} ` +
            `(${perS.toFixed(2)} ids/s, ${http.rate.toFixed(2)} req/s, 429s ${http.counters.rateLimited}) · ` +
            `refilled ${counts.refilled} (items p1 ${counts.items_page1}) cancelled ${counts.cancelled} ` +
            `unavailable ${counts.unavailable} ` +
            `failed ${counts.failed} · ETA ${fmtDuration((todo.length - counts.asked) / perS)}`,
        )
      }
    }
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    await saveProgress()
    await http.close()
  }

  const result = {
    ...counts,
    remaining: todo.length - counts.refilled - counts.unavailable,
    stopped: stopping,
  }
  if (options.rebuildStats === false) return { ...result, population_n: null }

  console.log('[refill] rebuilding rarity stats…')
  const rebuilt = await rebuildRarityStats()
  saveState({
    ...loadState(),
    population_n: rebuilt.population_n,
    min_end_date: rebuilt.min_end,
    max_end_date: rebuilt.max_end,
  })
  return { ...result, population_n: rebuilt.population_n }
}
