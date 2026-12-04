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

export type BazaarState = {
  known_auction_ids: number[]
  max_end_date: string | null
  min_end_date: string | null
  population_n: number
}

export function loadState(): BazaarState {
  if (!existsSync(STATE_PATH)) {
    return {
      known_auction_ids: [],
      max_end_date: null,
      min_end_date: null,
      population_n: 0,
    }
  }
  const raw = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as BazaarState
  return raw
}

export function saveState(state: BazaarState): void {
  mkdirSync(dirname(STATE_PATH), { recursive: true })
  const ids = [...new Set(state.known_auction_ids.map((x) => Number(x)))].sort((a, b) => a - b)
  const next = { ...state, known_auction_ids: ids, population_n: ids.length }
  writeFileSync(STATE_PATH, `${JSON.stringify(next, null, 2)}\n`)
}

export function knownAuctionIds(state?: BazaarState): Set<number> {
  const st = state ?? loadState()
  return new Set(st.known_auction_ids.map((x) => Number(x)))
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