import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isPlaceholderEntry } from './canon.ts'
import type { AuctionFact } from './models.ts'
import { REFILL_BELOW_SCHEMA, auctionFactToRow, rowToAuctionFact, utcIsoNow } from './models.ts'
import { DERIVED_COLUMNS, deriveRow, derivedVersion, type Derived } from './derive.ts'
import { parquetSource, queryRows, readParquet, readParquetMetadata, writeParquet, type Columns } from './parquet.ts'
import {
  MANIFEST_PATH,
  AUCTIONS_DIR,
  SCHEMA_VERSION,
  STATE_PATH,
  auctionsPartitionPath,
  derivedDirFor,
  derivedPathFor,
  partitionDay,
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
 * Columns of an auctions file: every field `auctionFactToRow` can write (what the scrape returned).
 * `details` is the auction page's sections as JSON text (its keys are the page's own labels, which
 * differ between auctions). The derived fields are in a file of their own (`derive.ts`).
 */
export const RAW_COLUMNS: Columns = {
  auction_id: 'INTEGER',
  character_name: 'VARCHAR',
  world: 'VARCHAR',
  vocation: 'VARCHAR',
  sex: 'VARCHAR',
  level: 'INTEGER',
  auction_end: 'VARCHAR',
  auction_end_date: 'VARCHAR',
  bid_value: 'BIGINT',
  has_been_bidded: 'BOOLEAN',
  achievement_names: 'VARCHAR[]',
  achievement_ids: 'VARCHAR[]',
  bestiary_slugs: 'VARCHAR[]',
  bosstiary_slugs: 'VARCHAR[]',
  quest_names: 'VARCHAR[]',
  quest_keys: 'VARCHAR[]',
  item_keys: 'VARCHAR[]',
  outfit_slugs: 'VARCHAR[]',
  mount_ids: 'VARCHAR[]',
  unknown_metrics: 'VARCHAR[]',
  live: 'BOOLEAN',
  cancelled: 'BOOLEAN',
  schema: 'INTEGER',
  details: 'VARCHAR',
  details_partial: 'VARCHAR[]',
  scraped_at: 'VARCHAR',
}

/** Metadata keys of a derived file: the {@link derivedVersion} and the hash of the auctions file it came from. */
const DERIVED_VERSION_KEY = 'derived_version'
const SOURCE_HASH_KEY = 'source_hash'

/** A stored row as a Parquet row: `details` as JSON text. */
export function rowToParquet(row: Record<string, unknown>): Record<string, unknown> {
  return row.details === undefined ? row : { ...row, details: JSON.stringify(row.details) }
}

/** A Parquet row back as the stored row. */
export function rowFromParquet(row: Record<string, unknown>): Record<string, unknown> {
  return typeof row.details === 'string' ? { ...row, details: JSON.parse(row.details) } : row
}

function fileHash(path: string): string {
  return Bun.hash(readFileSync(path)).toString(16)
}

/** Raw partition files, oldest day first. */
export function auctionPartitions(dir = AUCTIONS_DIR): { day: string; path: string }[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map((name) => ({ day: partitionDay(name), path: join(dir, name) }))
    .filter((p): p is { day: string; path: string } => p.day !== null)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** A partition's stored rows, in file order (by auction id); none when it doesn't exist. */
export async function readPartitionRows(path: string): Promise<Record<string, unknown>[]> {
  if (!existsSync(path)) return []
  return (await readParquet(path)).map(rowFromParquet)
}

export function partitionExists(path: string): boolean {
  return existsSync(path)
}

async function readFacts(path: string): Promise<AuctionFact[]> {
  return (await readPartitionRows(path)).map(rowToAuctionFact)
}

/** Writes stored rows sorted by auction id, then the day's derived file. */
export async function writePartitionRows(path: string, rows: readonly Record<string, unknown>[]): Promise<void> {
  const sorted = [...rows].sort((a, b) => Number(a.auction_id) - Number(b.auction_id))
  await writeParquet(path, sorted.map(rowToParquet), RAW_COLUMNS)
  await writeDerived(path, sorted)
}

/** The derived file of one auctions file, from its stored rows (in auction id order). */
async function writeDerived(path: string, rows: readonly Record<string, unknown>[]): Promise<void> {
  await writeParquet(
    derivedPathFor(path),
    rows.map((row) => ({ auction_id: row.auction_id, ...deriveRow(row) })),
    DERIVED_COLUMNS,
    { [DERIVED_VERSION_KEY]: derivedVersion(), [SOURCE_HASH_KEY]: fileHash(path) },
  )
}

/**
 * Bring the derived files in line with the auctions files: (re)derive each day whose derived file
 * is missing, was made with another {@link derivedVersion} (a new wiki catalog, a mapping fix) or
 * from another version of the auctions file, and drop derived files of days that have none. The
 * auctions files are only read. Returns the days derived.
 */
export async function ensureDerived(dir = AUCTIONS_DIR): Promise<string[]> {
  const files = auctionPartitions(dir)
  const derivedDir = derivedDirFor(dir)
  const derivedOf = new Map(files.map((f) => [f.path, derivedPathFor(f.path)]))
  const meta = await readParquetMetadata([...derivedOf.values()].filter((p) => existsSync(p)))
  const current = derivedVersion()
  const stale = files.filter((f) => {
    const m = meta.get(derivedOf.get(f.path)!)
    return m?.[DERIVED_VERSION_KEY] !== current || m[SOURCE_HASH_KEY] !== fileHash(f.path)
  })
  for (const { path } of stale) await writeDerived(path, await readPartitionRows(path))
  const days = new Set(files.map((f) => f.day))
  if (existsSync(derivedDir)) {
    for (const name of readdirSync(derivedDir)) {
      const day = partitionDay(name)
      if (day && !days.has(day)) rmSync(join(derivedDir, name))
    }
  }
  if (stale.length) console.log(`[derive] derived ${stale.length} of ${files.length} days (version ${current})`)
  return stale.map((f) => f.day)
}

/** What the site build reads from each auction: the identifying fields and `derived`. */
export type DerivedAuction = {
  auction_id: number
  character_name: string
  world: string
  level: number
  auction_end_date: string
  unknown_metrics?: string[]
  derived: Derived
}

/**
 * Every stored auction once, the first stored copy of an id kept (oldest partition first, then by
 * auction id), in that order. Run {@link ensureDerived} first.
 */
export async function readDerivedAuctions(dir = AUCTIONS_DIR): Promise<DerivedAuction[]> {
  const files = auctionPartitions(dir).map((p) => p.path)
  if (!files.length) return []
  const list = (paths: string[]) => paths.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ')
  // Joined per day (file name) and auction id; `d` as a column is the derived row as a struct.
  const rows = await queryRows(
    `SELECT a.auction_id, a.character_name, a.world, a.level, a.auction_end_date, a.unknown_metrics,
            d AS derived
     FROM read_parquet([${list(files)}], filename = true) a
     JOIN (SELECT * EXCLUDE (filename), parse_filename(filename) AS file
           FROM read_parquet([${list(files.map(derivedPathFor))}], filename = true)) d
       ON parse_filename(a.filename) = d.file AND a.auction_id = d.auction_id
     ORDER BY a.filename, a.auction_id`,
  )
  const seen = new Set<number>()
  const out: DerivedAuction[] = []
  for (const row of rows) {
    const a = row as unknown as DerivedAuction
    if (seen.has(a.auction_id)) continue
    const { auction_id: _id, file: _file, ...derived } = a.derived as Derived & { auction_id?: number; file?: string }
    a.derived = derived
    seen.add(a.auction_id)
    out.push(a)
  }
  return out
}

function writeFactsFile(path: string, facts: AuctionFact[]): Promise<void> {
  return writePartitionRows(path, facts.map(auctionFactToRow))
}

/**
 * The same test as {@link needsRefill}, in SQL over the raw files: a stored, ended auction with no
 * `details`, lists it lost, or a format below {@link REFILL_BELOW_SCHEMA}.
 */
const NEEDS_REFILL_SQL = `NOT coalesce(live, false) AND (len(coalesce(unknown_metrics, [])) > 0 OR details IS NULL OR details = 'null' OR coalesce(schema, 1) < ${REFILL_BELOW_SCHEMA})`

/**
 * Auction ids the sync has nothing more to fetch for: every stored fact except live snapshots
 * (replaced by the final sale once the auction ends). Facts that are stored but incomplete (no
 * `details`, or `unknown_metrics`) are counted in `incomplete` and left to `refill`, which
 * upgrades them for fewer requests than a fresh fetch.
 */
export async function knownAuctionIds(dir = AUCTIONS_DIR): Promise<{ complete: Set<number>; incomplete: number }> {
  const files = auctionPartitions(dir).map((p) => p.path)
  const complete = new Set<number>()
  let incomplete = 0
  if (!files.length) return { complete, incomplete }
  const rows = await queryRows(
    `SELECT auction_id, (${NEEDS_REFILL_SQL}) AS refill FROM ${parquetSource(files)} WHERE NOT coalesce(live, false)`,
  )
  for (const row of rows) {
    complete.add(Number(row.auction_id))
    if (row.refill === true) incomplete++
  }
  return { complete, incomplete }
}

/** A stored, ended auction that `refill` should upgrade: no `details` yet, or lists it lost. */
export function needsRefill(row: Record<string, unknown> | AuctionFact): boolean {
  if (row.live === true) return false
  const partial = Array.isArray(row.unknown_metrics) && row.unknown_metrics.length > 0
  return partial || !row.details || Number(row.schema ?? 1) < REFILL_BELOW_SCHEMA
}

/** Facts {@link needsRefill} picks, newest auction first (newer pages are likelier still served). */
export async function refillCandidates(dir = AUCTIONS_DIR): Promise<AuctionFact[]> {
  const files = auctionPartitions(dir).map((p) => p.path)
  if (!files.length) return []
  const rows = await queryRows(`SELECT * FROM ${parquetSource(files)} WHERE ${NEEDS_REFILL_SQL}`)
  return rows
    .map(rowFromParquet)
    .filter((row) => needsRefill(row))
    .map((row) => rowToAuctionFact(row))
    .sort((a, b) => b.auction_id - a.auction_id)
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
export async function writeFacts(
  facts: Iterable<AuctionFact>,
  partitionPath: (day: string) => string = auctionsPartitionPath,
): Promise<number> {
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
    const rows = await readFacts(path)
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
      rmSync(path, { force: true })
      rmSync(derivedPathFor(path), { force: true })
      continue
    }
    await writeFactsFile(path, [...kept, ...rows])
    written += rows.length
    if (rows.length) console.log(`[facts] wrote ${rows.length} rows → ${path}`)
  }
  return written
}

/** Every stored fact (as `rowToAuctionFact` reads it), one partition at a time, oldest day first. */
export async function* iterAllFactRows(dir = AUCTIONS_DIR): AsyncGenerator<Record<string, unknown>> {
  for (const { path } of auctionPartitions(dir)) {
    for (const fact of await readFacts(path)) yield fact as unknown as Record<string, unknown>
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