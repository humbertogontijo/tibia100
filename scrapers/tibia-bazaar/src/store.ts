import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { isPlaceholderEntry } from './canon.ts'
import type { AuctionFact } from './models.ts'
import { FACT_SCHEMA, auctionFactToRow, rowToAuctionFact, utcIsoNow } from './models.ts'
import {
  AUCTIONS_DIR,
  AUCTIONS_FILE,
  MANIFEST_PATH,
  SCHEMA_VERSION,
  STATE_PATH,
  auctionsPartitionPath,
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
  /**
   * Cancelled auctions an earlier sync recorded without storing them. The sync now stores them as
   * facts (`cancelled: true`), asks for these again, and drops each id once it is stored.
   */
  cancelled: IdRanges
  /** Ids tibia.com answers with its error page (unused ids or auctions it no longer serves). */
  dead: IdRanges
  /** Auctions still open at the last scan: `[id, end unix seconds]`; skipped until they end. */
  running: [number, number][]
  /**
   * Stored facts `refill` found tibia.com no longer serves (its error page): the stored fact stays
   * as it is and refill doesn't ask again.
   */
  refill_unavailable: IdRanges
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
    refill_unavailable: [],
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
    `  "dead": ${JSON.stringify(state.dead)},`,
    `  "refill_unavailable": ${JSON.stringify(state.refill_unavailable)}`,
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
 * Auction ids the sync has nothing more to fetch for: every stored fact except live snapshots
 * (replaced by the final sale once the auction ends). Facts that are stored but incomplete (no
 * `details`, or `unknown_metrics`) are counted in `incomplete` and left to `refill`, which
 * upgrades them for fewer requests than a fresh fetch.
 */
export function knownAuctionIds(): { complete: Set<number>; incomplete: number } {
  const complete = new Set<number>()
  let incomplete = 0
  for (const row of iterAllFactRows()) {
    if (row.live === true) continue
    complete.add(Number(row.auction_id))
    if (needsRefill(row)) incomplete++
  }
  return { complete, incomplete }
}

/** A stored, ended auction that `refill` should upgrade: no `details` yet, or lists it lost. */
export function needsRefill(row: Record<string, unknown> | AuctionFact): boolean {
  if (row.live === true) return false
  const partial = Array.isArray(row.unknown_metrics) && row.unknown_metrics.length > 0
  return partial || !row.details || Number(row.schema ?? 1) < FACT_SCHEMA
}

/** Facts {@link needsRefill} picks, newest auction first (newer pages are likelier still served). */
export function refillCandidates(): AuctionFact[] {
  const out: AuctionFact[] = []
  for (const row of iterAllFactRows()) if (needsRefill(row)) out.push(row as unknown as AuctionFact)
  return out.sort((a, b) => b.auction_id - a.auction_id)
}

/**
 * A partition's lines. Partitions written before facts went plain are `<path>.gz`; they are read
 * as they are and replaced by the plain file the next time the partition is written.
 */
export function readFactLines(path: string): string[] {
  let text: string
  if (existsSync(path)) text = readFileSync(path, 'utf8')
  else if (existsSync(`${path}.gz`)) text = gunzipSync(readFileSync(`${path}.gz`)).toString('utf8')
  else return []
  return text.split('\n').filter((l) => l.trim())
}

export function partitionExists(path: string): boolean {
  return existsSync(path) || existsSync(`${path}.gz`)
}

function readJsonl(path: string): AuctionFact[] {
  return readFactLines(path).map((l) => rowToAuctionFact(JSON.parse(l) as Record<string, unknown>))
}

/** Writes encoded rows sorted by auction id (stable diffs), dropping a legacy `.gz` copy. */
export function writeFactLines(path: string, rows: { id: number; line: string }[]): void {
  mkdirSync(dirname(path), { recursive: true })
  const sorted = [...rows].sort((a, b) => a.id - b.id)
  writeFileSync(path, sorted.map((r) => `${r.line}\n`).join(''))
  rmSync(`${path}.gz`, { force: true })
}

function writeJsonl(path: string, facts: AuctionFact[]): void {
  writeFactLines(
    path,
    facts.map((f) => ({ id: f.auction_id, line: JSON.stringify(auctionFactToRow(f)) })),
  )
}

const LIST_FIELDS = [
  'achievement_ids',
  'bestiary_slugs',
  'bosstiary_slugs',
  'quest_keys',
  'item_keys',
  'outfit_slugs',
  'mount_ids',
] as const

/**
 * A re-fetch must never lose data. tibia.com blanks some sections of older auctions (achievements
 * show "No achievements." months after the auction, with 0 achievement points), so when the new
 * snapshot has an empty list the earlier one had filled, keep the earlier list.
 */
export function keepEarlierLists(next: AuctionFact, prev: AuctionFact | undefined): AuctionFact {
  if (!prev) return next
  const out: AuctionFact = { ...next }
  const kept: string[] = []
  for (const field of LIST_FIELDS) {
    // An earlier list holding only an empty-state row ("No Bosstiary entries.") had nothing.
    const earlier = prev[field].filter((s) => !isPlaceholderEntry(s))
    if (next[field].length === 0 && earlier.length > 0) {
      out[field] = earlier
      kept.push(field)
    }
  }
  if (kept.includes('achievement_ids')) {
    // The titles go with the ids: a blanked page has none, so keep the earlier ones (if any).
    if (prev.achievement_names?.length) out.achievement_names = prev.achievement_names
    else delete out.achievement_names
  }
  if (kept.includes('achievement_ids') && out.details) {
    // The page's 0 points go with the blanked list; keep the earlier value, or drop it as unknown.
    const general = { ...out.details.general }
    const earlier = prev.details?.general.achievement_points
    if (earlier !== undefined) general.achievement_points = earlier
    else delete general.achievement_points
    out.details = { ...out.details, general }
  }
  if (kept.length) {
    console.log(`[facts] auction ${next.auction_id}: page now empty for ${kept.join(', ')}, kept earlier`)
  }
  return out
}

/** `YYYY-MM-DD` shifted by `days`. */
function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * Store facts in their end-date partitions, replacing any stored row for the same auction. Facts
 * older than {@link FACT_SCHEMA} 3 were filed under the UTC end date, current ones under the CET
 * date, so an auction ending 22:00–24:00 UTC moves one day: the stored row is looked up in the
 * neighbouring days too and removed from there, else both copies would count (and readers keep
 * the first one, the stale one).
 */
export function writeFacts(
  facts: Iterable<AuctionFact>,
  partitionPath: (day: string) => string = auctionsPartitionPath,
): number {
  const incoming = new Map<number, AuctionFact>()
  for (const fact of facts) incoming.set(fact.auction_id, fact)
  if (!incoming.size) return 0

  const days = new Set<string>()
  for (const f of incoming.values()) {
    for (const shift of [-1, 0, 1]) days.add(shiftDay(f.auction_end_date, shift))
  }
  // Stored rows of these auctions (preferring the one already in the right day), and the
  // partitions to rewrite.
  const previous = new Map<number, AuctionFact>()
  const partitions = new Map<string, AuctionFact[]>()
  for (const day of [...days].sort()) {
    const path = partitionPath(day)
    if (!partitionExists(path)) continue
    const rows = readJsonl(path)
    let touched = false
    for (const row of rows) {
      const next = incoming.get(row.auction_id)
      if (!next) continue
      touched = true
      if (!previous.has(row.auction_id) || day === next.auction_end_date) {
        previous.set(row.auction_id, row)
      }
    }
    if (touched || [...incoming.values()].some((f) => f.auction_end_date === day)) {
      partitions.set(day, rows)
    }
  }

  let written = 0
  const targetDays = new Set([...incoming.values()].map((f) => f.auction_end_date))
  for (const day of new Set([...partitions.keys(), ...targetDays])) {
    const path = partitionPath(day)
    const existing = partitions.get(day) ?? []
    const kept = existing.filter((r) => !incoming.has(r.auction_id))
    const moved = existing.filter((r) => {
      const target = incoming.get(r.auction_id)?.auction_end_date
      return target != null && target !== day
    }).length
    const rows = [...incoming.values()]
      .filter((f) => f.auction_end_date === day)
      .map((f) => keepEarlierLists(f, previous.get(f.auction_id)))
    if (!rows.length && !moved) continue
    if (moved) console.log(`[facts] moved ${moved} rows out of ${path} (filed under another end date)`)
    if (kept.length + rows.length === 0) {
      rmSync(dirname(path), { recursive: true, force: true })
      continue
    }
    writeJsonl(path, [...kept, ...rows])
    written += rows.length
    if (rows.length) console.log(`[facts] wrote ${rows.length} rows → ${path}`)
  }
  return written
}

export function* iterAllFactRows(): Generator<Record<string, unknown>> {
  if (!existsSync(AUCTIONS_DIR)) return
  const dates = readdirSync(AUCTIONS_DIR)
    .filter((d) => d.startsWith('date='))
    .sort()
  for (const dateDir of dates) {
    for (const fact of readJsonl(join(AUCTIONS_DIR, dateDir, AUCTIONS_FILE))) {
      yield fact as unknown as Record<string, unknown>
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