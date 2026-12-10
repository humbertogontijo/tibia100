import { mkdirSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { RARITY_JSON_GZ, STATS_DIR } from './paths.ts'
import { iterAllFactRows, writeManifest } from './store.ts'

const METRIC_FIELDS: Record<string, string> = {
  achievement: 'achievement_ids',
  bestiary: 'bestiary_slugs',
  bosstiary: 'bosstiary_slugs',
  quest: 'quest_keys',
  item: 'item_keys',
  outfit: 'outfit_slugs',
  mount: 'mount_ids',
}

type Counter = Map<string, number>

export type RebuildResult = {
  population_n: number
  min_end: string | null
  max_end: string | null
  rarity_rows: number
  known_auction_ids: number[]
}

export async function rebuildRarityStats(
  rows?: Iterable<Record<string, unknown>> | AsyncIterable<Record<string, unknown>>,
): Promise<RebuildResult> {
  const counters = new Map<string, Counter>()
  for (const metric of Object.keys(METRIC_FIELDS)) {
    counters.set(metric, new Map())
  }

  let population = 0
  /** Auctions whose list for a metric is known (see `AuctionFact.unknown_metrics`). */
  const populationByMetric: Record<string, number> = {}
  let min_end: string | null = null
  let max_end: string | null = null
  const seenIds = new Set<number>()

  const source = rows ?? iterAllFactRows()
  for await (const row of source) {
    const aid = Number(row.auction_id)
    if (seenIds.has(aid)) continue
    seenIds.add(aid)
    population += 1
    const day =
      typeof row.auction_end_date === 'string' ? row.auction_end_date : null
    if (day) {
      if (min_end === null || day < min_end) min_end = day
      if (max_end === null || day > max_end) max_end = day
    }
    const unknown = new Set((row.unknown_metrics as string[] | undefined) ?? [])
    for (const [metric, field] of Object.entries(METRIC_FIELDS)) {
      if (unknown.has(metric)) continue
      populationByMetric[metric] = (populationByMetric[metric] ?? 0) + 1
      const values = (row[field] as unknown[]) ?? []
      const counter = counters.get(metric)!
      const unique = new Set<string>()
      for (const v of values) {
        if (v !== null && v !== undefined && String(v)) unique.add(String(v))
      }
      for (const slug of unique) {
        counter.set(slug, (counter.get(slug) ?? 0) + 1)
      }
    }
  }

  const outRows: {
    metric: string
    slug: string
    holder_count: number
    population_pct: number
  }[] = []

  for (const [metric, counter] of counters) {
    const metricPopulation = populationByMetric[metric] ?? 0
    const sorted = [...counter.entries()].sort((a, b) => b[1] - a[1])
    for (const [slug, count] of sorted) {
      const pct = metricPopulation ? (100.0 * count) / metricPopulation : 0
      outRows.push({
        metric,
        slug,
        holder_count: count,
        population_pct: Math.round(pct * 1_000_000) / 1_000_000,
      })
    }
  }

  mkdirSync(STATS_DIR, { recursive: true })
  const payload = {
    population_n: population,
    population_by_metric: populationByMetric,
    min_auction_end_date: min_end,
    max_auction_end_date: max_end,
    rows: outRows,
  }
  writeFileSync(RARITY_JSON_GZ, gzipSync(Buffer.from(JSON.stringify(payload), 'utf8')))

  writeManifest({ population_n: population, min_end, max_end })
  console.log(
    `[stats] population=${population} rarity_rows=${outRows.length} → rarity.json.gz`,
  )

  return {
    population_n: population,
    min_end,
    max_end,
    rarity_rows: outRows.length,
    known_auction_ids: [...seenIds].sort((a, b) => a - b),
  }
}