/**
 * Bazaar scan by auction id, newest first, down to `epoch`.
 *
 * First it refills stored facts that are incomplete (see `refill`; about one request each, and
 * nothing to do once they're all complete), then it scans for new ids. Stop it at any point and run
 * it again: it carries on with whichever phase was unfinished.
 *
 * Every id between the newest auction on the bazaar and the epoch is asked for once; ids that already
 * have a fact are skipped, even an incomplete one (`refill` upgrades those for fewer requests).
 * Finished and cancelled auctions become facts (a cancelled page still shows the whole character);
 * dead ids are recorded in `state.json` so they are never asked for again. Ids an earlier version
 * recorded as cancelled without a fact are asked for again and dropped from that list once
 * stored. Auctions still running are remembered with their end time and revisited on
 * the first run after they end. Stopping (Ctrl-C) at any point keeps everything fetched so far.
 *
 * Throughput is bounded by tibia.com's per-IP rate limit (see `TibiaHttp`), so the loop is
 * sequential and spends no request it can avoid: no list pages, no re-fetching settled ids, and
 * the full stats rebuild runs once at the end instead of on every flush.
 */
import { fetchAuctionById, fetchNewestAuctionId } from './fetch.ts'
import { TibiaHttp } from './http_client.ts'
import { refill, type RefillResult } from './refill.ts'
import type { AuctionFact } from './models.ts'
import { rebuildRarityStats } from './stats.ts'
import {
  knownAuctionIds,
  loadState,
  rangesToSet,
  saveState,
  setToRanges,
  writeFacts,
  type BazaarState,
} from './store.ts'

export type SyncOptions = {
  /** Lowest auction id to scan down to (saved in state.json for later runs). */
  epoch?: number
  /** Stop after asking for this many ids (handy for a quick check). */
  maxIds?: number | null
  /** Request ceiling per second; the client backs off below it on 429s. */
  rate?: number
  /** Write facts + state every N fetched auctions. */
  flushEvery?: number
  /** Ask again for ids previously recorded as dead. */
  recheckDead?: boolean
  /** Refill incomplete facts before scanning (default true). */
  refill?: boolean
  /** Time the refill phase may take per run, so the scan still gets its turn (default: until every
   * fact is refilled). CI sets it: a fact schema bump (Echo Wardens, schema 4) can queue every stored
   * fact, about two days of requests, and capped the daily job still scans new auctions and works
   * through the backlog over several runs, newest first. */
  refillMinutes?: number | null
  /** Time the whole run may take; both phases stop asking then and save (default: no limit).
   * CI sets it below the job's timeout so the data still gets committed. */
  maxMinutes?: number | null
}


export type SyncResult = {
  /** The refill phase; `null` when it was turned off. */
  refill: RefillResult | null
  asked: number
  facts: number
  /** Of `facts`, auctions the seller cancelled. */
  cancelled: number
  dead: number
  running: number
  failed: number
  remaining: number
  population_n: number
  min_end: string | null
  max_end: string | null
}

const fmtDuration = (s: number) => {
  if (!Number.isFinite(s)) return '?'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d ? `${d}d${h}h` : h ? `${h}h${m}m` : `${m}m`
}

export async function sync(options: SyncOptions = {}): Promise<SyncResult> {
  const flushEvery = options.flushEvery ?? 100
  const maxIds = options.maxIds ?? null
  const recheckDead = options.recheckDead ?? false
  const started = Date.now()
  const minutes = (m: number | null | undefined) => (m == null ? Infinity : started + m * 60_000)
  const deadline = minutes(options.maxMinutes)

  // Refill first: a request there upgrades a stored fact, a scan request is a third of a new one.
  // `--max-ids` caps each phase, so a quick check stays quick.
  const refilled =
    options.refill === false
      ? null
      : await refill({
          maxIds,
          rate: options.rate,
          flushEvery,
          deadline: Math.min(deadline, minutes(options.refillMinutes)),
          rebuildStats: false,
        })
  if (refilled?.stopped) return await finishEarly(refilled)

  // Loaded after the refill, which saves its own progress to the state.
  const state: BazaarState = loadState()
  if (options.epoch != null) state.epoch = options.epoch

  const { complete: known, incomplete } = await knownAuctionIds()
  const cancelled = rangesToSet(state.cancelled)
  const dead = rangesToSet(state.dead)
  const nowS = () => Date.now() / 1000
  const running = new Map(state.running)

  const http = new TibiaHttp({ rate: options.rate })
  const newest = Math.max(await fetchNewestAuctionId(http), state.newest_seen ?? 0)
  state.newest_seen = newest

  const isSettled = (id: number) =>
    known.has(id) ||
    (!recheckDead && dead.has(id)) ||
    (running.get(id) ?? 0) > nowS()
  let todo = 0
  for (let id = newest; id >= state.epoch; id--) if (!isSettled(id)) todo++
  console.log(
    `[scan] ids ${state.epoch}..${newest} · have ${known.size} facts` +
      (incomplete ? ` (${incomplete} still incomplete)` : '') +
      ' · ' +
      `${todo.toLocaleString()} ids to ask · ceiling ${http.maxRate}/s`,
  )

  let stopping = false
  const onSignal = () => {
    if (stopping) process.exit(130)
    stopping = true
    console.log('\n[scan] stopping after the current auction (Ctrl-C again to quit immediately)…')
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  const pending: AuctionFact[] = []
  const counts = { asked: 0, facts: 0, cancelled: 0, dead: 0, running: 0, failed: 0 }
  const saveProgress = async () => {
    if (pending.length) {
      await writeFacts(pending)
      pending.length = 0
    }
    state.cancelled = setToRanges(cancelled)
    state.dead = setToRanges(dead)
    state.running = [...running].filter(([, end]) => end > nowS() - 86400).sort((a, b) => a[0] - b[0])
    saveState(state)
  }

  const t0 = performance.now()
  let lastLog = 0
  try {
    for (let id = newest; id >= state.epoch; id--) {
      if (stopping) break
      if (isSettled(id)) continue
      if (maxIds !== null && counts.asked >= maxIds) break
      if (Date.now() >= deadline) {
        console.log('[scan] time budget used up; the next run carries on')
        break
      }
      counts.asked++
      try {
        const out = await fetchAuctionById(http, id)
        switch (out.kind) {
          case 'fact':
            pending.push(out.fact)
            known.add(id)
            cancelled.delete(id)
            running.delete(id)
            dead.delete(id)
            counts.facts++
            if (out.fact.cancelled) counts.cancelled++
            break
          case 'dead':
            dead.add(id)
            counts.dead++
            break
          case 'running':
            // Unknown end: look again in an hour.
            running.set(id, out.end ? out.end.getTime() / 1000 : nowS() + 3600)
            counts.running++
            break
        }
      } catch (exc) {
        counts.failed++
        console.log(`[scan] id=${id} failed: ${exc}`)
      }

      if (pending.length >= flushEvery) await saveProgress()
      const elapsed = (performance.now() - t0) / 1000
      if (elapsed - lastLog >= 30) {
        lastLog = elapsed
        const perS = counts.asked / elapsed
        const left = todo - counts.asked
        console.log(
          `[scan] id ${id} · asked ${counts.asked.toLocaleString()}/${todo.toLocaleString()} ` +
            `(${perS.toFixed(2)} ids/s, ${http.rate.toFixed(2)} req/s, 429s ${http.counters.rateLimited}) · ` +
            `facts ${counts.facts} cancelled ${counts.cancelled} dead ${counts.dead} running ${counts.running} ` +
            `failed ${counts.failed} · ETA ${fmtDuration(left / perS)}`,
        )
      }
    }
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    await saveProgress()
    await http.close()
  }

  console.log('[scan] rebuilding rarity stats…')
  const rebuilt = await rebuildRarityStats()
  state.population_n = rebuilt.population_n
  state.min_end_date = rebuilt.min_end
  state.max_end_date = rebuilt.max_end
  saveState(state)

  let remaining = 0
  for (let id = newest; id >= state.epoch; id--) if (!isSettled(id)) remaining++
  return {
    refill: refilled,
    ...counts,
    remaining,
    population_n: rebuilt.population_n,
    min_end: rebuilt.min_end,
    max_end: rebuilt.max_end,
  }
}

/** Stopped during the refill phase: rebuild stats for what was refilled and skip the scan. */
async function finishEarly(refilled: RefillResult): Promise<SyncResult> {
  console.log('[scan] skipped (stopped during refill) · rebuilding rarity stats…')
  const rebuilt = await rebuildRarityStats()
  const state = loadState()
  state.population_n = rebuilt.population_n
  state.min_end_date = rebuilt.min_end
  state.max_end_date = rebuilt.max_end
  saveState(state)
  return {
    refill: refilled,
    asked: 0,
    facts: 0,
    cancelled: 0,
    dead: 0,
    running: 0,
    failed: 0,
    remaining: -1,
    population_n: rebuilt.population_n,
    min_end: rebuilt.min_end,
    max_end: rebuilt.max_end,
  }
}
