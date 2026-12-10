/**
 * Write the bazaar half of the bundle: the auctions, names, holders and scores Parquet files, and the
 * catalog. The map's files are `world.ts`.
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BAZAAR_FILES,
  bazaarFileName,
  HOLDERS_ROW_GROUP,
  HOLDER_LISTS,
  holderKey,
  PARQUET_ROW_GROUP,
  type BazaarFile,
  type BazaarSnapshot,
  type EntryBase as Base,
  type HolderFile,
  type HolderList,
  type ParquetFileInfo,
  type SiteCatalog,
} from '@tibia100/shared/siteData'
import { INLINE_MAX } from './encode.ts'
import { cleanStaleBuildDirs } from './lock.ts'
import { writeSiteParquet } from './parquet.ts'
import type { Holders } from './tally.ts'

/** "Who had it" (see `HolderFile`): the auction rows inline when few, else row deltas or the bitset. */
function holderFile(bits: Uint8Array, holders: Holders): HolderFile {
  const indices: number[] = []
  for (let byte = 0; byte < holders.bitBytes; byte++) {
    const v = bits[byte]!
    if (!v) continue
    for (let bit = 0; bit < 8; bit++) if (v & (1 << bit)) indices.push(byte * 8 + bit)
  }
  const n = indices.length
  if (n <= INLINE_MAX) return { n, rows: indices.map((r) => holders.rows[r]!) }
  const d = indices.map((r, k) => (k ? r - indices[k - 1]! : r))
  const bitsetChars = Math.ceil((holders.bitBytes * 4) / 3)
  return JSON.stringify(d).length < bitsetChars ? { n, d } : { n, b: Buffer.from(bits).toString('base64url') }
}

/** Write the bundle to `outDir`; returns each Parquet file's size and footer. */
export function writeBundle(
  outDir: string,
  b: {
    catalog: Omit<SiteCatalog, 'files'>
    /** Each holder list's entries, in the order the holder bitsets index them. */
    lists: Record<HolderList, Base[]>
    latestByName: Map<string, BazaarSnapshot>
    byAuctionId: Map<number, BazaarSnapshot>
    holders: Holders
    scores: { key: number; thresholds: number[] }[]
  },
): Record<BazaarFile, ParquetFileInfo> {
  const { version } = b.catalog
  // Everything goes to a private staging folder first and is swapped in at the end, so a build
  // running at the same time (the dev server rebuilds on its own) or a page loading mid-build never
  // sees a half-written bundle.
  mkdirSync(outDir, { recursive: true })
  cleanStaleBuildDirs(outDir)
  const stage = join(outDir, `.build-${process.pid}-${Date.now()}`)
  mkdirSync(stage)
  try {
    const { rows } = b.holders
    const rowOfAuction = new Map(rows.map((r, i) => [r[0], i]))
    const files = {} as Record<BazaarFile, ParquetFileInfo>

    // The table and every snapshot, newest first: a holder set names rows of this file.
    files.auctions = writeSiteParquet(join(stage, bazaarFileName('auctions')), version, PARQUET_ROW_GROUP, [
      { name: 'auction_id', data: rows.map((r) => r[0]), type: 'INT32', key: true },
      { name: 'name', data: rows.map((r) => r[1]), type: 'STRING' },
      { name: 'level', data: rows.map((r) => r[2]), type: 'INT32' },
      { name: 'vocation', data: rows.map((r) => r[3]), type: 'STRING' },
      { name: 'world', data: rows.map((r) => r[4]), type: 'STRING' },
      { name: 'date', data: rows.map((r) => r[5]), type: 'STRING' },
      { name: 'snapshot', data: rows.map((r) => JSON.stringify(b.byAuctionId.get(r[0])!)), type: 'STRING' },
    ])

    // Names point at the row of the auction's snapshot rather than repeating it.
    const names = [...b.latestByName].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
    files.names = writeSiteParquet(join(stage, bazaarFileName('names')), version, PARQUET_ROW_GROUP, [
      { name: 'name', data: names.map(([n]) => n), type: 'STRING', key: true },
      { name: 'row', data: names.map(([, s]) => rowOfAuction.get(s.i)!), type: 'INT32' },
    ])

    // "Who had it" lists, read when an entry is opened.
    const holders: [string, string][] = []
    for (const list of HOLDER_LISTS) {
      for (const [i, bits] of b.holders.bits[list]) {
        holders.push([holderKey(list, b.lists[list][i]!.key), JSON.stringify(holderFile(bits, b.holders))])
      }
    }
    holders.sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
    files.holders = writeSiteParquet(join(stage, bazaarFileName('holders')), version, HOLDERS_ROW_GROUP, [
      { name: 'key', data: holders.map(([k]) => k), type: 'STRING', key: true },
      { name: 'holders', data: holders.map(([, h]) => h), type: 'STRING' },
    ])

    // Percentile thresholds, one row per combination of counted categories (see `scoreTable.ts`).
    files.scores = writeSiteParquet(join(stage, bazaarFileName('scores')), version, PARQUET_ROW_GROUP, [
      { name: 'key', data: b.scores.map((r) => r.key), type: 'INT32', key: true },
      { name: 'thresholds', data: b.scores.map((r) => JSON.stringify(r.thresholds)), type: 'STRING' },
    ])

    writeFileSync(join(stage, 'catalog.json'), JSON.stringify({ ...b.catalog, files } satisfies SiteCatalog))

    // Swap in: the data files first, the catalog (which names the version they carry) last. The
    // JSON shard folders of older builds go.
    for (const dir of ['bazaar', 'auctions', 'holders']) rmSync(join(outDir, dir), { recursive: true, force: true })
    for (const f of BAZAAR_FILES) {
      rmSync(join(outDir, `${f}.parquet`), { force: true })
      renameSync(join(stage, bazaarFileName(f)), join(outDir, bazaarFileName(f)))
    }
    renameSync(join(stage, 'catalog.json'), join(outDir, 'catalog.json'))
    rmSync(stage, { recursive: true, force: true })
    return files
  } catch (err) {
    rmSync(stage, { recursive: true, force: true })
    throw err
  }
}
