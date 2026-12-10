/**
 * Reads rows out of a Parquet file a few byte ranges at a time (HTTP Range requests in the browser),
 * for the files `site-data` writes (see `siteData.ts`): sorted by a key, row groups whose footer
 * statistics bound the key, small pages with an offset index.
 *
 * A keyed lookup costs, after the footer (one exact request, then cached):
 *   1. the group's key column, and in parallel the offset index of each column to return;
 *   2. the one page of each returned column that holds the row.
 * Every byte range is fetched once and kept, so a later lookup in the same group or page is free.
 */
import { parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData } from 'hyparquet'
import { decompress } from 'fzstd'
import type { ParquetFileInfo } from './siteData'

/** Bytes `[start, end)` of the file. */
export type RangeFetch = (start: number, end: number) => Promise<ArrayBuffer>

const compressors = {
  ZSTD: (input: Uint8Array, outputLength: number) => decompress(input, new Uint8Array(outputLength)),
}

/** An AsyncBuffer that fetches each range once, serves sub-ranges of anything fetched, and can prefetch. */
class RangeCache implements AsyncBuffer {
  private ranges: { start: number; end: number; data: Promise<ArrayBuffer> }[] = []

  constructor(
    readonly byteLength: number,
    private readonly fetchRange: RangeFetch,
  ) {}

  /** Start fetching a range now, for a read that will need it. */
  prefetch(start: number, end: number): void {
    if (!this.find(start, end)) void this.add(start, end).catch(() => {})
  }

  slice(start: number, end = this.byteLength): Promise<ArrayBuffer> {
    const hit = this.find(start, end)
    if (hit) return hit.data.then((b) => b.slice(start - hit.start, end - hit.start))
    return this.add(start, end)
  }

  private find(start: number, end: number) {
    return this.ranges.find((r) => r.start <= start && end <= r.end)
  }

  private add(start: number, end: number): Promise<ArrayBuffer> {
    const range = { start, end, data: this.fetchRange(start, end) }
    this.ranges.push(range)
    range.data.catch(() => {
      this.ranges = this.ranges.filter((r) => r !== range)
    })
    return range.data
  }
}

export type Row = Record<string, unknown>
export type Group = { index: number; start: number; end: number }

/** The group of `groups` (in file order) holding row `row`. */
function groupAt(groups: readonly Group[], row: number): Group | null {
  let lo = 0
  let hi = groups.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const g = groups[mid]!
    if (row < g.start) hi = mid - 1
    else if (row >= g.end) lo = mid + 1
    else return g
  }
  return null
}

export class ParquetTable {
  private readonly file: RangeCache
  private meta: Promise<FileMetaData> | null = null

  constructor(
    fetchRange: RangeFetch,
    private readonly info: ParquetFileInfo,
  ) {
    this.file = new RangeCache(info.bytes, fetchRange)
  }

  /** The footer: one request for exactly its bytes, then kept. */
  metadata(): Promise<FileMetaData> {
    if (!this.meta) {
      this.meta = parquetMetadataAsync(this.file, { initialFetchSize: this.info.footer })
      this.meta.catch(() => {
        this.meta = null
      })
    }
    return this.meta
  }

  /** A key-value metadata entry of the file (`version`). */
  async kv(key: string): Promise<string | undefined> {
    return (await this.metadata()).key_value_metadata?.find((e) => e.key === key)?.value ?? undefined
  }

  get rows(): Promise<number> {
    return this.metadata().then((m) => Number(m.num_rows))
  }

  /** Each row group's rows `[start, end)`, in file order. */
  async groups(): Promise<Group[]> {
    let start = 0
    return (await this.metadata()).row_groups.map((g, index) => {
      const group = { index, start, end: start + Number(g.num_rows) }
      start = group.end
      return group
    })
  }

  /** The row group holding row `row`. */
  async groupOfRow(row: number): Promise<Group | null> {
    return groupAt(await this.groups(), row)
  }

  /** The row group whose `column` statistics (min/max) take in `value`. */
  async groupOfKey(column: string, value: string | number): Promise<Group | null> {
    let start = 0
    for (const [index, g] of (await this.metadata()).row_groups.entries()) {
      const end = start + Number(g.num_rows)
      const stats = g.columns.find((c) => c.meta_data?.path_in_schema[0] === column)?.meta_data?.statistics
      const min = stats?.min_value as string | number | undefined
      const max = stats?.max_value as string | number | undefined
      if (min != null && max != null && min <= value && value <= max) return { index, start, end }
      start = end
    }
    return null
  }

  /** Fetch the offset indexes of `columns` in a group now (a later page read would wait for them). */
  async prefetchOffsetIndexes(group: Group, columns: readonly string[]): Promise<void> {
    const rg = (await this.metadata()).row_groups[group.index]!
    for (const c of rg.columns) {
      if (!columns.includes(c.meta_data?.path_in_schema[0] ?? '')) continue
      if (c.offset_index_offset == null || !c.offset_index_length) continue
      const start = Number(c.offset_index_offset)
      this.file.prefetch(start, start + c.offset_index_length)
    }
  }

  /** Rows `[start, end)`, only the pages those rows are on. */
  async read(start: number, end: number, columns: readonly string[]): Promise<Row[]> {
    const metadata = await this.metadata()
    return (await parquetReadObjects({
      file: this.file,
      metadata,
      rowStart: start,
      rowEnd: end,
      columns: [...columns],
      compressors,
      useOffsetIndex: true,
    })) as Row[]
  }

  /** The values of one column over a whole group, kept per group. */
  private groupColumns = new Map<string, Promise<unknown[]>>()
  column(group: Group, column: string): Promise<unknown[]> {
    const id = `${group.index}/${column}`
    let p = this.groupColumns.get(id)
    if (!p) {
      p = this.read(group.start, group.end, [column]).then((rows) => rows.map((r) => r[column]))
      p.catch(() => this.groupColumns.delete(id))
      this.groupColumns.set(id, p)
    }
    return p
  }

  /**
   * The first row whose `keyColumn` equals `value` (the file sorted by it), with `columns`.
   * `wholeGroup`: read `columns` over the whole group with the key column (one round trip less,
   * for columns as small as the key, such as a row number); otherwise their offset indexes are
   * fetched alongside the key column and only the row's pages after it.
   */
  async lookup(
    keyColumn: string,
    value: string | number,
    columns: readonly string[],
    { wholeGroup = false }: { wholeGroup?: boolean } = {},
  ): Promise<{ row: number; values: Row } | null> {
    const group = await this.groupOfKey(keyColumn, value)
    if (!group) return null
    if (wholeGroup) {
      const [keys, ...others] = await Promise.all([keyColumn, ...columns].map((c) => this.column(group, c)))
      const i = keys!.indexOf(value)
      if (i < 0) return null
      return { row: group.start + i, values: Object.fromEntries(columns.map((c, k) => [c, others[k]![i]])) }
    }
    void this.prefetchOffsetIndexes(group, columns)
    const keys = await this.column(group, keyColumn)
    const i = keys.indexOf(value)
    if (i < 0) return null
    const row = group.start + i
    const [values] = await this.read(row, row + 1, columns)
    return values ? { row, values } : null
  }

  /** Row `row` with `columns`. */
  async at(row: number, columns: readonly string[]): Promise<Row | null> {
    const group = await this.groupOfRow(row)
    if (!group) return null
    const [values] = await this.read(row, row + 1, columns)
    return values ?? null
  }
}
