import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import type { AuctionFact } from './models.ts'
import { rowToAuctionFact, utcIsoNow } from './models.ts'
import {
  FACTS_DIR,
  MANIFEST_PATH,
  SCHEMA_VERSION,
  STATE_PATH,
  factsPartitionPath,
} from './paths.ts'

/** Sorted, non-overlapping inclusive id ranges: `[[from, to], …]`. */
export type IdRanges = [number, number][]

/**
 * Scan bookkeeping. Facts are the source of truth for auctions we have; the state only records
 * ids that settled *without* a fact, so they are never fetched again.
 */
export type BazaarState = {
  /** Lowest auction id the scan goes down to. */
  epoch: number
  /** Cancelled auctions (nothing to keep). */
  cancelled: IdRanges
  /** Ids tibia.com answers with its error page (unused ids or auctions it no longer serves). */
  dead: IdRanges
  /** Auctions still open at the last scan: `[id, end unix seconds]`; skipped until they end. */
  running: [number, number][]
  /** Newest auction id seen on the bazaar at the last scan. */
  newest_seen: number | null
  max_end_date: string | null
  min_end_date: string | null
  population_n: number
}

export const DEFAULT_EPOCH = 1_910_000

export function loadState(): BazaarState {
  const empty: BazaarState = {
    epoch: DEFAULT_EPOCH,
    cancelled: [],
    dead: [],
    running: [],
    newest_seen: null,
    max_end_date: null,
    min_end_date: null,
    population_n: 0,
  }
  if (!existsSync(STATE_PATH)) return empty
  // Older states carried `known_auction_ids`; facts already say that, so it is dropped.
  const raw = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as Partial<BazaarState>
  return {
    ...empty,
    ...Object.fromEntries(Object.entries(raw).filter(([k]) => k in empty)),
  } as BazaarState
}

export function saveState(state: BazaarState): void {
  mkdirSync(dirname(STATE_PATH), { recursive: true })
  const lines = [
    '{',
    `  "epoch": ${state.epoch},`,
    `  "newest_seen": ${JSON.stringify(state.newest_seen)},`,
    `  "min_end_date": ${JSON.stringify(state.min_end_date)},`,
    `  "max_end_date": ${JSON.stringify(state.max_end_date)},`,
    `  "population_n": ${state.population_n},`,
    `  "cancelled": ${JSON.stringify(state.cancelled)},`,
    `  "running": ${JSON.stringify(state.running)},`,
    `  "dead": ${JSON.stringify(state.dead)}`,
    '}',
  ]
  writeFileSync(STATE_PATH, `${lines.join('\n')}\n`)
}

export function rangesToSet(ranges: IdRanges): Set<number> {
  const out = new Set<number>()
  for (const [a, b] of ranges) for (let i = a; i <= b; i++) out.add(i)
  return out
}

export function setToRanges(ids: Iterable<number>): IdRanges {
  const sorted = [...new Set(ids)].sort((a, b) => a - b)
  const out: IdRanges = []
  for (const id of sorted) {
    const last = out[out.length - 1]
    if (last && id === last[1] + 1) last[1] = id
    else out.push([id, id])
  }
  return out
}

/**
 * Auction ids we already have complete facts for. Facts with `unknown_metrics` (written by the
 * old broken parser) are left out so the scan fetches them again and replaces them.
 */
export function knownAuctionIds(): { complete: Set<number>; incomplete: number } {
  const complete = new Set<number>()
  let incomplete = 0
  for (const row of iterAllFactRows()) {
    if (Array.isArray(row.unknown_metrics) && row.unknown_metrics.length) incomplete++
    else complete.add(Number(row.auction_id))
  }
  return { complete, incomplete }
}

function readJsonlGz(path: string): AuctionFact[] {
  if (!existsSync(path)) return []
  const compressed = readFileSync(path)
  const text = gunzipSync(compressed).toString('utf8')
  const rows: AuctionFact[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    rows.push(rowToAuctionFact(JSON.parse(trimmed) as Record<string, unknown>))
  }
  return rows
}

function writeJsonlGz(path: string, facts: AuctionFact[]): void {
  mkdirSync(dirname(path), { recursive: true })
  const body = facts.map((f) => JSON.stringify(f)).join('\n') + (facts.length ? '\n' : '')
  writeFileSync(path, gzipSync(Buffer.from(body, 'utf8')))
}

export function writeFacts(facts: Iterable<AuctionFact>): number {
  const byDay = new Map<string, AuctionFact[]>()
  for (const fact of facts) {
    const bucket = byDay.get(fact.auction_end_date) ?? []
    bucket.push(fact)
    byDay.set(fact.auction_end_date, bucket)
  }

  let written = 0
  for (const day of [...byDay.keys()].sort()) {
    const rows = byDay.get(day)!
    const path = factsPartitionPath(day)
    let merged = rows
    if (existsSync(path)) {
      const existing = readJsonlGz(path)
      const newIds = new Set(rows.map((r) => r.auction_id))
      const kept = existing.filter((r) => !newIds.has(r.auction_id))
      merged = [...kept, ...rows]
    }
    writeJsonlGz(path, merged)
    written += rows.length
    console.log(`[facts] wrote ${rows.length} rows → ${path}`)
  }
  return written
}

export function* iterAllFactRows(): Generator<Record<string, unknown>> {
  if (!existsSync(FACTS_DIR)) return
  const dates = readdirSync(FACTS_DIR)
    .filter((d) => d.startsWith('date='))
    .sort()
  for (const dateDir of dates) {
    const jsonl = `${FACTS_DIR}/${dateDir}/auctions.jsonl.gz`
    const parquet = `${FACTS_DIR}/${dateDir}/auctions.parquet`
    if (existsSync(jsonl)) {
      for (const fact of readJsonlGz(jsonl)) {
        yield fact as unknown as Record<string, unknown>
      }
    } else if (existsSync(parquet)) {
      console.warn(`[facts] skip parquet partition (run migrate-parquet): ${parquet}`)
    }
  }
}

export function writeManifest(options: {
  population_n: number
  min_end: string | null
  max_end: string | null
}): void {
  mkdirSync(dirname(MANIFEST_PATH), { recursive: true })
  const payload = {
    schema_version: SCHEMA_VERSION,
    generated_at: utcIsoNow(),
    population_n: options.population_n,
    min_auction_end_date: options.min_end,
    max_auction_end_date: options.max_end,
    stats: {
      rarity_json_gz: 'data/stats/rarity.json.gz',
    },
    metrics: [
      'achievement',
      'bestiary',
      'bosstiary',
      'quest',
      'item',
      'outfit',
      'mount',
    ],
    notes:
      'population_pct = 100 * holder_count / population_n. ' +
      'Each auction snapshot counts once. Optimized for rarity/compare, not bazaar search.',
  }
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(payload, null, 2)}\n`)
}