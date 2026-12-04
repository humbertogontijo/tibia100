import { describe, expect, test } from 'bun:test'
import type { AuctionFact } from './models.ts'
import { keepEarlierLists } from './store.ts'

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
