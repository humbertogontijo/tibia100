import { describe, expect, test } from 'bun:test'
import type { AuctionFact } from './models.ts'
import { achievementIdsFromNames } from './canon.ts'
import { auctionFactToRow, rowToAuctionFact } from './models.ts'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readParquet } from './parquet.ts'
import {
  ensureDerived,
  keepEarlierLists,
  knownAuctionIds,
  needsRefill,
  readDerivedAuctions,
  readPartitionRows,
  refillCandidates,
  writeFacts,
  writePartitionRows,
} from './store.ts'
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
    const path = (day: string) => join(dir, "auctions", `${day}.parquet`)
    const ids = async (day: string) => (await readPartitionRows(path(day))).map((r) => rowToAuctionFact(r))
    return { dir, path, ids }
  }

  test('a re-fetch filed under the next day (UTC vs CET) replaces the old row', async () => {
    const { dir, path, ids } = setup()
    try {
      const end = '2026-09-27T22:30:00+00:00'
      await writeFacts([fact({ auction_id: 7, auction_end: end, auction_end_date: '2026-09-27', mount_ids: ['1'] }), fact({ auction_id: 8, auction_end_date: '2026-09-27' })], path)
      await writeFacts([fact({ auction_id: 7, auction_end: end, auction_end_date: '2026-09-28', achievement_ids: ['616'], schema: 3 })], path)
      expect((await ids('2026-09-27')).map((f) => f.auction_id)).toEqual([8])
      const [moved] = await ids('2026-09-28')
      expect(moved!.auction_id).toBe(7)
      expect(moved!.achievement_ids).toEqual(['616'])
      // The earlier row is still used for lists the new page blanked.
      expect(moved!.mount_ids).toEqual(['1'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a partition left empty by a move is removed; same-day re-fetches replace in place', async () => {
    const { dir, path, ids } = setup()
    try {
      await writeFacts([fact({ auction_id: 7, auction_end_date: '2026-09-27' })], path)
      await writeFacts([fact({ auction_id: 7, auction_end_date: '2026-09-28' })], path)
      expect(existsSync(path('2026-09-27'))).toBe(false)
      await writeFacts([fact({ auction_id: 7, auction_end_date: '2026-09-28', level: 200 })], path)
      expect((await ids('2026-09-28')).map((f) => [f.auction_id, f.level])).toEqual([[7, 200]])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('rows are sorted by auction id', async () => {
    const { dir, path, ids } = setup()
    try {
      const day = '2026-09-27'
      await writeFacts([9, 3].map((id) => fact({ auction_id: id, auction_end_date: day })), path)
      await writeFacts([fact({ auction_id: 5, auction_end_date: day })], path)
      expect((await ids(day)).map((f) => f.auction_id)).toEqual([3, 5, 9])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('auction files', () => {
  const rows = [
    // Schema 5: the page's rows, names as listed.
    auctionFactToRow(
      fact({
        auction_id: 11,
        auction_end_date: '2026-09-27',
        achievement_names: ['Sail Away!', 'Not In The Catalog'],
        quest_names: ['The Djinn War - Efreet Faction'],
        quest_keys: ['the_djinn_war__efreet_faction'],
        bestiary_slugs: ['butterfly', 'fish'],
        bosstiary_slugs: ['abyssador'],
        schema: 5,
        details: {
          auction_start: '2026-09-25T10:00:00+00:00',
          bestiary: [['Butterfly', 4, 151, 0], ['Butterfly', 3, 19, 0], ['Fish', 2, 16, 0, 1]],
          bosstiary: [['Abyssador', 3, 172]],
          titles: ['Aspiring Huntsman'],
        } as never,
      }),
    ),
    // Older: keys matched at scrape time, no details.
    auctionFactToRow(fact({ auction_id: 12, auction_end_date: '2026-09-27', achievement_ids: ['616'], bestiary_slugs: ['fish'], schema: 2 })),
  ]

  test('scraped fields read back exactly as written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'facts-'))
    try {
      const path = join(dir, 'auctions', '2026-09-27.parquet')
      await writePartitionRows(path, rows)
      expect(await readPartitionRows(path)).toEqual(rows.map((r) => JSON.parse(JSON.stringify(r))))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('derived holds the mapped values the site reads', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'facts-'))
    try {
      await writePartitionRows(join(dir, 'auctions', '2026-09-27.parquet'), rows)
      const [a, b] = await readDerivedAuctions(join(dir, 'auctions'))
      expect(a!.derived.achievement_ids).toBe('616')
      expect(a!.derived.achievement_unknown).toEqual(['Not In The Catalog'])
      expect(a!.derived.quest_keys).toBe('the_djinn_war__efreet_faction')
      expect(a!.derived.day).toBe('2026-09-25')
      expect(a!.derived.bosstiary_progress).toBe('abyssador')
      expect(a!.derived.bosstiary_steps).toBe('3')
      const fish = a!.derived.bestiary_progress!.split(' ').indexOf('fishcreature')
      expect([a!.derived.bestiary_steps![fish], a!.derived.bestiary_mastery![fish], a!.derived.bestiary_echo![fish]]).toEqual(['2', '0', '1'])
      expect(a!.derived.bestiary_keys.split(' ')).not.toContain('butterfly')
      expect(a!.derived.titles).toEqual(['Aspiring Huntsman'])
      expect(b!.derived.achievement_ids).toBe('616')
      expect(b!.derived.bestiary_progress).toBeNull()
      expect(b!.derived.bestiary_echo).toBeNull()
      expect(b!.derived.bestiary_keys).toBe('fishcreature')
      expect(b!.derived.day).toBe('2026-09-27')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('derived files follow the mapping version and the auctions file; auctions files are never rewritten', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'facts-'))
    try {
      const auctions = join(dir, 'auctions')
      const path = join(auctions, '2026-09-27.parquet')
      const derived = join(dir, 'derived', '2026-09-27.parquet')
      await writePartitionRows(path, rows)
      expect(await ensureDerived(auctions)).toEqual([])
      const scraped = readFileSync(path)
      // Another mapping version made it.
      const { writeParquet } = await import('./parquet.ts')
      const { DERIVED_COLUMNS } = await import('./derive.ts')
      await writeParquet(derived, await readParquet(derived), DERIVED_COLUMNS, { derived_version: 'old' })
      expect(await ensureDerived(auctions)).toEqual(['2026-09-27'])
      expect(readFileSync(path).equals(scraped)).toBe(true)
      // Missing, then made from another version of the auctions file.
      rmSync(derived)
      expect(await ensureDerived(auctions)).toEqual(['2026-09-27'])
      const { RAW_COLUMNS } = await import('./store.ts')
      await writeParquet(path, (await readParquet(path)).slice(1), RAW_COLUMNS)
      expect(await ensureDerived(auctions)).toEqual(['2026-09-27'])
      expect((await readDerivedAuctions(auctions)).map((a) => a.auction_id)).toEqual([12])
      // A day without an auctions file loses its derived file.
      rmSync(path)
      expect(await ensureDerived(auctions)).toEqual([])
      expect(existsSync(derived)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('known ids and refill candidates come from the files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'facts-'))
    try {
      await writePartitionRows(join(dir, 'auctions', '2026-09-27.parquet'), [
        ...rows,
        auctionFactToRow(fact({ auction_id: 13, auction_end_date: '2026-09-27', live: true })),
      ])
      const known = await knownAuctionIds(join(dir, 'auctions'))
      expect([...known.complete].sort()).toEqual([11, 12])
      // 12 has no details (schema 2): refill picks it; 11 is complete, 13 still running.
      expect(known.incomplete).toBe(1)
      expect((await refillCandidates(join(dir, 'auctions'))).map((f) => f.auction_id)).toEqual([12])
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
