/**
 * The site's Parquet files (see `siteData.ts`), laid out for reading a few byte ranges at a time:
 * row groups of a fixed row count whose key column carries exact min/max statistics, ~8 KB pages
 * with an offset index (so one row costs one page per column), zstd. Other columns keep no
 * statistics: nothing reads them, and they would only grow the footer every lookup fetches.
 */
import { writeFileSync } from 'node:fs'
import { parquetWriteBuffer, type ColumnSource } from 'hyparquet-writer'
import type { ParquetFileInfo } from '@tibia100/shared/siteData'

/** Uncompressed bytes per page: smaller pages read less per row but grow each offset index. */
const PAGE_SIZE = 8192
/** Level 19 took ~37 s of a ~80 s build for files ~3% smaller; 9 is a fraction of that. */
const ZSTD_LEVEL = 9

export type SiteColumn = { name: string; data: unknown[]; type: 'INT32' | 'STRING'; key?: boolean }

export function writeSiteParquet(path: string, version: string, rowGroupSize: number, columns: SiteColumn[]): ParquetFileInfo {
  const columnData: ColumnSource[] = columns.map((c) => ({
    name: c.name,
    data: c.data as ColumnSource['data'],
    type: c.type,
    nullable: false,
    statistics: c.key === true,
  }))
  const buf = new Uint8Array(
    parquetWriteBuffer({
      columnData,
      rowGroupSize,
      pageSize: PAGE_SIZE,
      codec: 'ZSTD',
      compressors: { ZSTD: (input: Uint8Array) => Bun.zstdCompressSync(input, { level: ZSTD_LEVEL }) },
      // Key bounds must be exact: a truncated max would hide keys past it.
      statisticsTruncateLength: Infinity,
      kvMetadata: [{ key: 'version', value: version }],
    }),
  )
  writeFileSync(path, buf)
  const footer = new DataView(buf.buffer, buf.byteOffset + buf.byteLength - 8, 4).getUint32(0, true) + 8
  return { bytes: buf.byteLength, footer }
}
