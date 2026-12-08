import { join, resolve } from 'node:path'

/** Monorepo root (`packages/bazaar-data/../..`). */
export const REPO_ROOT = resolve(import.meta.dir, '..', '..', '..')
export const DATA_DIR = join(REPO_ROOT, 'data')
export const AUCTIONS_DIR = join(DATA_DIR, 'auctions')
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

/**
 * One end-date partition: plain JSON lines sorted by auction id. Not gzipped on purpose: git stores
 * a gzip file whole on every rewrite, but plain text as deltas, so a refill that changes a few rows
 * costs a few rows of history instead of the whole file.
 */
export const AUCTIONS_FILE = 'auctions.jsonl'

export function auctionsPartitionPath(endDate: string): string {
  return join(AUCTIONS_DIR, `date=${endDate}`, AUCTIONS_FILE)
}
