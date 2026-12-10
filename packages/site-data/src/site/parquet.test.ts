import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ParquetTable, type RangeFetch } from '@tibia100/shared/parquetTable'
import { writeSiteParquet } from './parquet.ts'

/** A file read through byte ranges, counting the requests. */
function local(path: string) {
  const bytes = readFileSync(path)
  const requests: [number, number][] = []
  const fetchRange: RangeFetch = async (start, end) => {
    requests.push([start, end])
    return bytes.buffer.slice(bytes.byteOffset + start, bytes.byteOffset + end) as ArrayBuffer
  }
  return { fetchRange, requests }
}

/** Deterministic text that doesn't compress much. */
const noise = (seed: number, words: number) =>
  Array.from({ length: words }, (_, k) => (Math.imul(seed + 1, 2654435761) ^ Math.imul(k + 1, 40503)) >>> 0)
    .map((n) => n.toString(36))
    .join('')

describe('site Parquet files', () => {
  const n = 5000
  // Newest first, like auctions.parquet: ids descending.
  const ids = Array.from({ length: n }, (_, i) => 900_000 - i * 3)
  const names = ids.map((id) => `name ${String(id).padStart(7, '0')}`).sort()

  test('a keyed lookup reads the footer, the group key column and one page per column', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-parquet-'))
    try {
      const path = join(dir, 'auctions.parquet')
      const info = writeSiteParquet(path, 'v1', 2048, [
        { name: 'auction_id', data: ids, type: 'INT32', key: true },
        // Bitset-like text that compresses about as poorly as a real snapshot.
        { name: 'snapshot', data: ids.map((id) => JSON.stringify({ i: id, a: noise(id, 40) })), type: 'STRING' },
      ])
      const { fetchRange, requests } = local(path)
      const table = new ParquetTable(fetchRange, info)
      expect(await table.kv('version')).toBe('v1')
      expect(requests).toEqual([[info.bytes - info.footer, info.bytes]])

      const id = ids[3000]!
      const hit = await table.lookup('auction_id', id, ['snapshot'])
      expect(hit!.row).toBe(3000)
      expect(JSON.parse(hit!.values.snapshot as string).i).toBe(id)
      // Footer, then key column + snapshot offset index (in parallel), then the snapshot page.
      expect(requests.length).toBe(4)
      const bytes = requests.reduce((s, [a, b]) => s + b - a, 0)
      expect(bytes).toBeLessThan(info.bytes / 10)

      expect(await table.lookup('auction_id', 900_001, ['snapshot'])).toBeNull()
      expect(await table.lookup('auction_id', 1, ['snapshot'])).toBeNull()
      expect(((await table.at(4999, ['auction_id'])) as { auction_id: number }).auction_id).toBe(ids[4999]!)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('string keys: exact statistics, so every key is found', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-parquet-'))
    try {
      const path = join(dir, 'names.parquet')
      // Long shared prefixes: truncated statistics would put keys in the wrong group.
      const long = names.map((s) => `a very long shared prefix for every name ${s}`)
      const info = writeSiteParquet(path, 'v1', 512, [
        { name: 'name', data: long, type: 'STRING', key: true },
        { name: 'row', data: long.map((_, i) => i), type: 'INT32' },
      ])
      const table = new ParquetTable(local(path).fetchRange, info)
      for (const i of [0, 511, 512, 2047, 4999]) {
        expect((await table.lookup('name', long[i]!, ['row']))?.values.row).toBe(i)
      }
      expect(await table.lookup('name', 'nobody', ['row'])).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
