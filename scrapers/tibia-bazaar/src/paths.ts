import { basename, dirname, join, resolve } from 'node:path'

/** Monorepo root (`scrapers/tibia-bazaar/../..`). */
export const REPO_ROOT = resolve(import.meta.dir, '..', '..', '..')
/** The bazaar data: a checkout of the `data` branch (see `scripts/data-branch.sh`), not part of `main`. */
export const DATA_DIR = join(REPO_ROOT, 'data', 'tibia-bazaar')
/** One Parquet file per auction end date: what the scrape returned. */
export const AUCTIONS_DIR = join(DATA_DIR, 'auctions')
/** Beside each auctions file, the same day's derived fields (`derive.ts`). */
export const DERIVED_DIR = join(DATA_DIR, 'derived')
export const STATS_DIR = join(DATA_DIR, 'stats')
export const MANIFEST_PATH = join(DATA_DIR, 'manifest.json')
export const STATE_PATH = join(DATA_DIR, 'state.json')
export const RARITY_JSON_GZ = join(STATS_DIR, 'rarity.json.gz')

export const SCHEMA_VERSION = 1

/** One end-date partition: a Parquet file of the stored rows, sorted by auction id. */
export function auctionsPartitionPath(endDate: string): string {
  return join(AUCTIONS_DIR, `${endDate}.parquet`)
}

/** `YYYY-MM-DD` of a partition file name, or null for anything else in the folder. */
export function partitionDay(fileName: string): string | null {
  return /^(\d{4}-\d{2}-\d{2})\.parquet$/.exec(fileName)?.[1] ?? null
}

/** The derived file of an auctions file: `<data>/derived/<day>.parquet` beside `<data>/auctions/`. */
export function derivedPathFor(auctionsPath: string): string {
  return join(dirname(dirname(auctionsPath)), 'derived', basename(auctionsPath))
}

/** The derived folder beside an auctions folder. */
export function derivedDirFor(auctionsDir: string): string {
  return join(dirname(auctionsDir), 'derived')
}
