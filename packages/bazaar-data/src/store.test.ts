import { describe, expect, test } from 'bun:test'
import type { AuctionFact } from './models.ts'
import { achievementIdsFromNames } from './canon.ts'
import { rowToAuctionFact } from './models.ts'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { keepEarlierLists, writeFacts } from './store.ts'

const fact = (over: Partial<AuctionFact>): AuctionFact => ({
  auction_id: 1,
  character_name: 'A',
  world: 'W',
  vocation: 'Knight',
  sex: 'male',
  level: 100,
  auction_end: '2026-06-30T10:00:00+00:00',
  auction_end_date: '2026-06-30',
  bid_value: 1,
  has_been_bidded: true,
  achievement_ids: [],
  bestiary_slugs: [],
  bosstiary_slugs: [],
  quest_keys: [],
  item_keys: [],
  outfit_slugs: [],
  mount_ids: [],
  scraped_at: '2026-12-04T00:00:00+00:00',
  ...over,
})

describe('keepEarlierLists', () => {
  test('a list the page blanked keeps its earlier values; points go unknown', () => {
    const prev = fact({ achievement_ids: ['1', '2'], bestiary_slugs: ['rat'] })
    const next = fact({
      bestiary_slugs: ['rat', 'cave rat'],
      schema: 2,
      details: { general: { achievement_points: 0, level: 100 } } as unknown as AuctionFact['details'],
    })
    const out = keepEarlierLists(next, prev)
    expect(out.achievement_ids).toEqual(['1', '2'])
    expect(out.bestiary_slugs).toEqual(['rat', 'cave rat'])
    expect(out.details!.general.achievement_points).toBeUndefined()
    expect(out.details!.general.level).toBe(100)
  })

  test('nothing earlier, or nothing blanked: the new fact as is', () => {
    const next = fact({ achievement_ids: ['3'] })
    expect(keepEarlierLists(next, undefined)).toBe(next)
    expect(keepEarlierLists(next, fact({ achievement_ids: ['1'] })).achievement_ids).toEqual(['3'])
  })
})

describe('achievement titles', () => {
  test('ids are worked out from stored titles with the current catalog', () => {
    // A row scraped while the catalog lacked "Sail Away!": stale ids, full titles.
    const row = { ...fact({ achievement_ids: ['584'] }), achievement_names: ['Principled', 'Sail Away!', 'Not Yet In Wiki'] }
    const f = rowToAuctionFact(row as unknown as Record<string, unknown>)
    expect(f.achievement_ids).toEqual(['584', '616'])
    expect(achievementIdsFromNames(row.achievement_names).unknown).toEqual(['Not Yet In Wiki'])
  })

  test('older rows without titles keep their ids', () => {
    expect(rowToAuctionFact(fact({ achievement_ids: ['1', '2'] }) as unknown as Record<string, unknown>).achievement_ids).toEqual(['1', '2'])
  })

  test('a blanked page keeps the earlier titles with the earlier ids', () => {
    const prev = fact({ achievement_ids: ['616'], achievement_names: ['Sail Away!'] })
    const out = keepEarlierLists(fact({ achievement_names: [] }), prev)
    expect(out.achievement_ids).toEqual(['616'])
    expect(out.achievement_names).toEqual(['Sail Away!'])
  })
})

describe('writeFacts', () => {
  const setup = () => {
    const dir = mkdtempSync(join(tmpdir(), 'facts-'))
    const path = (day: string) => join(dir, `date=${day}`, 'auctions.jsonl.gz')
    const ids = (day: string) =>
      existsSync(path(day))
        ? gunzipSync(readFileSync(path(day)))
            .toString('utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => JSON.parse(l) as AuctionFact)
        : []
    return { dir, path, ids }
  }

  test('a re-fetch filed under the next day (UTC vs CET) replaces the old row', () => {
    const { dir, path, ids } = setup()
    try {
      const end = '2026-09-27T22:30:00+00:00'
      writeFacts([fact({ auction_id: 7, auction_end: end, auction_end_date: '2026-09-27', mount_ids: ['1'] }), fact({ auction_id: 8, auction_end_date: '2026-09-27' })], path)
      writeFacts([fact({ auction_id: 7, auction_end: end, auction_end_date: '2026-09-28', achievement_ids: ['616'], schema: 3 })], path)
      expect(ids('2026-09-27').map((f) => f.auction_id)).toEqual([8])
      const [moved] = ids('2026-09-28')
      expect(moved.auction_id).toBe(7)
      expect(moved.achievement_ids).toEqual(['616'])
      // The earlier row is still used for lists the new page blanked.
      expect(moved.mount_ids).toEqual(['1'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a partition left empty by a move is removed; same-day re-fetches replace in place', () => {
    const { dir, path, ids } = setup()
    try {
      writeFacts([fact({ auction_id: 7, auction_end_date: '2026-09-27' })], path)
      writeFacts([fact({ auction_id: 7, auction_end_date: '2026-09-28' })], path)
      expect(existsSync(join(dir, 'date=2026-09-27'))).toBe(false)
      writeFacts([fact({ auction_id: 7, auction_end_date: '2026-09-28', level: 200 })], path)
      expect(ids('2026-09-28').map((f) => [f.auction_id, f.level])).toEqual([[7, 200]])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
