/**
 * "Who had it" lists (see `HolderFile` in `@tibia100/shared/siteData`).
 *
 * Every auction is a row of `auctions.parquet`, newest first. An entry's row in `holders.parquet`
 * either inlines its rows (rare entries) or names table rows by index (deltas or a bitset), so a
 * page of results only reads the table pages it touches.
 */
import type { Group } from '@tibia100/shared/parquetTable'
import { holderKey, type AuctionRow, type HolderFile } from '@tibia100/shared/siteData'
import { checkedTable } from './bazaarFiles'
import type { Catalog, Metric } from './catalog'

export type { AuctionRow }

/** All auctions that had an entry, newest first: inline rows or table indices. */
export type HolderSet = { n: number; rows: AuctionRow[] } | { n: number; indices: Int32Array }

function decodeBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function decode(file: HolderFile): HolderSet {
  if (file.rows) return { n: file.n, rows: file.rows }
  const indices = new Int32Array(file.n)
  if (file.d) {
    let acc = 0
    file.d.forEach((gap, k) => {
      acc = k ? acc + gap : gap
      indices[k] = acc
    })
  } else if (file.b) {
    const bytes = decodeBase64Url(file.b)
    let k = 0
    for (let byte = 0; byte < bytes.length && k < file.n; byte++) {
      const v = bytes[byte]!
      if (!v) continue
      for (let bit = 0; bit < 8; bit++) if (v & (1 << bit)) indices[k++] = byte * 8 + bit
    }
  }
  return { n: file.n, indices }
}

const setCache = new Map<string, Promise<HolderSet>>()

export function loadHolderSet(catalog: Catalog, metric: Metric, key: string): Promise<HolderSet> {
  const id = `${catalog.version}/${metric}/${key}`
  let p = setCache.get(id)
  if (!p) {
    p = checkedTable(catalog, 'holders')
      .then((table) => table.lookup('key', holderKey(metric, key), ['holders']))
      .then((hit) => (hit ? decode(JSON.parse(hit.values.holders as string) as HolderFile) : { n: 0, rows: [] }))
    p.catch(() => setCache.delete(id))
    setCache.set(id, p)
  }
  return p
}

/** The group of `groups` (in row order) holding row `row`. */
function groupAt(groups: readonly Group[], row: number): Group | undefined {
  let lo = 0
  let hi = groups.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const g = groups[mid]!
    if (row < g.start) hi = mid - 1
    else if (row >= g.end) lo = mid + 1
    else return g
  }
  return undefined
}

const TABLE_COLUMNS = ['auction_id', 'name', 'level', 'vocation', 'world', 'date'] as const

/** Table rows for these indices, in the same order: per row group, the pages between its first and last index. */
export async function rowsAt(catalog: Catalog, indices: ArrayLike<number>): Promise<AuctionRow[]> {
  const table = await checkedTable(catalog, 'auctions')
  const groups = await table.groups()
  const byGroup = new Map<number, { lo: number; hi: number }>()
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k]!
    const g = groupAt(groups, i)
    if (!g) throw new Error(`no auction row ${i}`)
    const span = byGroup.get(g.index)
    if (!span) byGroup.set(g.index, { lo: i, hi: i })
    else {
      span.lo = Math.min(span.lo, i)
      span.hi = Math.max(span.hi, i)
    }
  }
  const rows = new Map<number, AuctionRow>()
  await Promise.all(
    [...byGroup.values()].map(async ({ lo, hi }) => {
      const read = await table.read(lo, hi + 1, TABLE_COLUMNS)
      read.forEach((r, k) =>
        rows.set(lo + k, [r.auction_id, r.name, r.level, r.vocation, r.world, r.date] as AuctionRow),
      )
    }),
  )
  const out: AuctionRow[] = []
  for (let k = 0; k < indices.length; k++) out.push(rows.get(indices[k]!)!)
  return out
}

export function holderPage(catalog: Catalog, set: HolderSet, from: number, to: number): Promise<AuctionRow[]> {
  return 'rows' in set ? Promise.resolve(set.rows.slice(from, to)) : rowsAt(catalog, set.indices.subarray(from, to))
}

export function allHolderRows(catalog: Catalog, set: HolderSet): Promise<AuctionRow[]> {
  return 'rows' in set ? Promise.resolve(set.rows) : rowsAt(catalog, set.indices)
}
