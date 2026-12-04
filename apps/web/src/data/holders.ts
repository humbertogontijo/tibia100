/**
 * "Who had it" lists (see `HolderFile` in packages/bazaar-data/src/site.ts).
 *
 * Every sold auction lives once in `holders/auctions/<chunk>.json`, newest first. An entry's file
 * either inlines its rows (rare entries) or names table rows by index (deltas or a bitset), so a
 * page of results only fetches the chunks it touches. Searching loads the chunks the entry spans.
 */
import { assetUrl } from '../lib/paths'
import type { Catalog, Metric } from './catalog'

export type AuctionRow = [auctionId: number, name: string, level: number, vocation: string, world: string, date: string]

type HolderFile = { n: number; rows?: AuctionRow[]; d?: number[]; b?: string }

/** All auctions that had an entry, newest first: inline rows or table indices. */
export type HolderSet = { n: number; rows: AuctionRow[] } | { n: number; indices: Int32Array }

const fileKey = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, '_')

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
    p = fetch(assetUrl(`data/holders/${metric}/${fileKey(key)}.json?v=${catalog.version}`)).then(async (r) => {
      if (r.status === 404) return { n: 0, rows: [] }
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return decode((await r.json()) as HolderFile)
    })
    p.catch(() => setCache.delete(id))
    setCache.set(id, p)
  }
  return p
}

const chunkCache = new Map<string, Promise<AuctionRow[]>>()

function loadChunk(catalog: Catalog, c: number): Promise<AuctionRow[]> {
  const id = `${catalog.version}/${c}`
  let p = chunkCache.get(id)
  if (!p) {
    p = fetch(assetUrl(`data/holders/auctions/${c}.json?v=${catalog.version}`)).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<AuctionRow[]>
    })
    p.catch(() => chunkCache.delete(id))
    chunkCache.set(id, p)
  }
  return p
}

/** Table rows for these indices, in the same order. */
export async function rowsAt(catalog: Catalog, indices: ArrayLike<number>): Promise<AuctionRow[]> {
  const size = catalog.auctions.chunk
  const chunkIds = new Set<number>()
  for (let k = 0; k < indices.length; k++) chunkIds.add(Math.floor(indices[k]! / size))
  const chunks = new Map<number, AuctionRow[]>()
  await Promise.all([...chunkIds].map(async (c) => chunks.set(c, await loadChunk(catalog, c))))
  const out: AuctionRow[] = []
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k]!
    out.push(chunks.get(Math.floor(i / size))![i % size]!)
  }
  return out
}

export function holderPage(catalog: Catalog, set: HolderSet, from: number, to: number): Promise<AuctionRow[]> {
  return 'rows' in set ? Promise.resolve(set.rows.slice(from, to)) : rowsAt(catalog, set.indices.subarray(from, to))
}

export function allHolderRows(catalog: Catalog, set: HolderSet): Promise<AuctionRow[]> {
  return 'rows' in set ? Promise.resolve(set.rows) : rowsAt(catalog, set.indices)
}
