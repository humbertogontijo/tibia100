import { describe, expect, test } from 'bun:test'
import type { AuctionFact } from './models.ts'
import { achievementIdsFromNames } from './canon.ts'
import { auctionFactToRow, rowToAuctionFact } from './models.ts'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { keepEarlierLists, needsRefill, writeFacts } from './store.ts'
import { repairFact, type RepairReport } from './repair.ts'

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

describe('placeholder entries', () => {
  test('an earlier list holding only an empty-state row is not kept', () => {
    const prev = fact({ bosstiary_slugs: ['nobosstiaryentries'], quest_keys: ['no_quest_line_finished_yet'] })
    const out = keepEarlierLists(fact({}), prev)
    expect(out.bosstiary_slugs).toEqual([])
    expect(out.quest_keys).toEqual([])
  })

  test('repair drops them without treating the fact as misparsed', () => {
    const outfits = Array.from({ length: 30 }, (_, i) => `${100 + i}:0`)
    const out = repairFact(
      fact({
        bosstiary_slugs: ['nobosstiaryentries'],
        quest_keys: ['no_quest_line_finished', 'no_rest_for_the_wicked'],
        outfit_slugs: outfits,
      }),
      emptyReport(),
    )
    expect(out.bosstiary_slugs).toEqual([])
    expect(out.quest_keys).toEqual(['no_rest_for_the_wicked'])
    expect(out.outfit_slugs).toEqual(outfits)
    expect(out.unknown_metrics).toBeUndefined()
  })
})

const emptyReport = (): RepairReport => ({
  facts: 0,
  changed: 0,
  unmatchedAchievements: new Map(),
  unknownByMetric: {},
  achievementNamesAdded: 0,
  achievementNamesUnmapped: 0,
})

describe('repair: achievement titles from ids', () => {
  test('ids-only facts get titles that resolve back to the same ids', () => {
    const report = emptyReport()
    const out = repairFact(fact({ achievement_ids: ['584', '616'] }), report)
    expect(out.achievement_names).toEqual(['Principled', 'Sail Away!'])
    expect(achievementIdsFromNames(out.achievement_names!).ids).toEqual(['584', '616'])
    expect(report.achievementNamesAdded).toBe(1)
  })

  test('an id missing from the catalog leaves the fact with ids only', () => {
    const report = emptyReport()
    const out = repairFact(fact({ achievement_ids: ['584', '999999'] }), report)
    expect(out.achievement_names).toBeUndefined()
    expect(out.achievement_ids).toEqual(['584', '999999'])
    expect(report.achievementNamesUnmapped).toBe(1)
  })
})

describe('cancelled auctions', () => {
  test('the flag survives a store round trip, and only when set', () => {
    const row = (f: AuctionFact) => JSON.parse(JSON.stringify(f)) as Record<string, unknown>
    expect(rowToAuctionFact(row(fact({ cancelled: true }))).cancelled).toBe(true)
    expect('cancelled' in rowToAuctionFact(row(fact({})))).toBe(false)
  })
})

describe('needsRefill', () => {
  const details = {} as AuctionFact['details']
  test('facts without details or with unknown metrics; never live snapshots', () => {
    expect(needsRefill(fact({}))).toBe(true)
    expect(needsRefill(fact({ schema: 4, details }))).toBe(false)
    expect(needsRefill(fact({ schema: 3, details }))).toBe(true)
    expect(needsRefill(fact({ schema: 4, details, unknown_metrics: ['outfit'] }))).toBe(true)
    expect(needsRefill(fact({ live: true }))).toBe(false)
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
    const path = (day: string) => join(dir, `date=${day}`, 'auctions.jsonl')
    const ids = (day: string) =>
      existsSync(path(day))
        ? readFileSync(path(day), 'utf8')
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

  test('a legacy gzip partition is read, then replaced by a plain file sorted by auction id', () => {
    const { dir, path, ids } = setup()
    try {
      const day = '2026-09-27'
      mkdirSync(join(dir, `date=${day}`), { recursive: true })
      const legacy = [9, 3].map((id) => JSON.stringify(fact({ auction_id: id, auction_end_date: day })))
      writeFileSync(`${path(day)}.gz`, gzipSync(Buffer.from(`${legacy.join('\n')}\n`)))
      writeFacts([fact({ auction_id: 5, auction_end_date: day })], path)
      expect(existsSync(`${path(day)}.gz`)).toBe(false)
      expect(ids(day).map((f) => f.auction_id)).toEqual([3, 5, 9])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('stored rows', () => {
  const details = (over: object) =>
    ({ bestiary: { bat: [2, 52, 0], rat: [4, 500, 1] }, bosstiary: { heraldoffire: [0, 1] }, items: { '3031:t1': 5, '236': 2 }, ...over }) as never

  test('lists rebuilt from details or names are left out, and come back on read', () => {
    const f = rowToAuctionFact({
      ...fact({ achievement_names: ['Sail Away!'], details: details({}) }),
      bestiary_slugs: ['bat', 'rat'],
      bosstiary_slugs: ['heraldoffire'],
      item_keys: ['236', '3031'],
    } as never)
    const row = auctionFactToRow(f)
    for (const k of ['achievement_ids', 'bestiary_slugs', 'bosstiary_slugs', 'item_keys']) expect(k in row).toBe(false)
    expect(rowToAuctionFact(JSON.parse(JSON.stringify(row)))).toEqual(f)
  })

  test('a list that differs from its rebuild is stored as it is', () => {
    const f = rowToAuctionFact({
      ...fact({ details: details({ bestiary: {} }), details_partial: ['items'] }),
      bestiary_slugs: ['bat'],
      item_keys: ['236', '3031', '9999'],
    } as never)
    const row = auctionFactToRow(f)
    expect(row.bestiary_slugs).toEqual(['bat'])
    expect(row.item_keys).toEqual(['236', '3031', '9999'])
    expect(rowToAuctionFact(JSON.parse(JSON.stringify(row)))).toEqual(f)
  })

  test('facts without details keep every list', () => {
    const f = fact({ achievement_ids: ['20'], bestiary_slugs: ['bat'], item_keys: ['236'] })
    const row = auctionFactToRow(f)
    expect(row.achievement_ids).toEqual(['20'])
    expect(row.bestiary_slugs).toEqual(['bat'])
    expect(rowToAuctionFact(JSON.parse(JSON.stringify(row)))).toEqual(rowToAuctionFact(f as never))
  })
})
