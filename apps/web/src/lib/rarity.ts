import { gunzipSync } from 'fflate'
import { assetUrl } from './baseUrl'

export type RarityMetric =
  | 'achievement'
  | 'bestiary'
  | 'bosstiary'
  | 'quest'
  | 'item'
  | 'outfit'
  | 'mount'

export type RarityRow = {
  metric: string
  slug: string
  holder_count: number
  population_pct?: number
}

export type RarityPayload = {
  population_n: number
  rows: RarityRow[]
}

export type RarityMaps = {
  populationN: number
  byMetric: Map<RarityMetric, Map<string, RarityRow>>
}

const RARITY_URL = assetUrl('data/stats/rarity.json.gz')

let cached: RarityMaps | null = null

export async function loadRarity(): Promise<RarityMaps> {
  if (cached) return cached
  const res = await fetch(RARITY_URL)
  if (!res.ok) throw new Error(`Failed to load rarity (${res.status})`)
  const buf = new Uint8Array(await res.arrayBuffer())
  const json = gunzipSync(buf)
  const text = new TextDecoder().decode(json)
  const payload = JSON.parse(text) as RarityPayload
  cached = buildRarityMaps(payload)
  return cached
}

export function buildRarityMaps(payload: RarityPayload): RarityMaps {
  const byMetric = new Map<RarityMetric, Map<string, RarityRow>>()
  for (const row of payload.rows) {
    if (!isRarityMetric(row.metric)) continue
    let map = byMetric.get(row.metric)
    if (!map) {
      map = new Map()
      byMetric.set(row.metric, map)
    }
    map.set(row.slug, row)
  }
  return { populationN: payload.population_n, byMetric }
}

function isRarityMetric(m: string): m is RarityMetric {
  return (
    m === 'achievement' ||
    m === 'bestiary' ||
    m === 'bosstiary' ||
    m === 'quest' ||
    m === 'item' ||
    m === 'outfit' ||
    m === 'mount'
  )
}

export function rarityPct(maps: RarityMaps, metric: RarityMetric, slug: string): number | null {
  const row = maps.byMetric.get(metric)?.get(slug)
  if (!row) return null
  if (typeof row.population_pct === 'number' && Number.isFinite(row.population_pct)) {
    return row.population_pct
  }
  if (maps.populationN > 0) {
    return (row.holder_count / maps.populationN) * 100
  }
  return null
}

export function rowsForMetric(maps: RarityMaps, metric: RarityMetric): RarityRow[] {
  const map = maps.byMetric.get(metric)
  if (!map) return []
  return [...map.values()]
}