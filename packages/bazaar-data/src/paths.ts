import { join, resolve } from 'node:path'

/** Monorepo root (`packages/bazaar-data/../..`). */
export const REPO_ROOT = resolve(import.meta.dir, '..', '..', '..')
export const DATA_DIR = join(REPO_ROOT, 'data')
export const FACTS_DIR = join(DATA_DIR, 'facts', 'auctions')
export const STATS_DIR = join(DATA_DIR, 'stats')
export const MANIFEST_PATH = join(DATA_DIR, 'manifest.json')
export const STATE_PATH = join(DATA_DIR, 'state.json')
export const RARITY_JSON_GZ = join(STATS_DIR, 'rarity.json.gz')

export const SCHEMA_VERSION = 1
export const METRICS = [
  'achievement',
  'bestiary',
  'bosstiary',
  'quest',
  'item',
  'outfit',
  'mount',
] as const

export function factsPartitionPath(endDate: string): string {
  return join(FACTS_DIR, `date=${endDate}`, 'auctions.jsonl.gz')
}

export function factsParquetPartitionPath(endDate: string): string {
  return join(FACTS_DIR, `date=${endDate}`, 'auctions.parquet')
}