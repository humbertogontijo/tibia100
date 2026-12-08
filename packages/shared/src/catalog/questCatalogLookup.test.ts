import { describe, expect, it } from 'bun:test'
import { achievementSlugForStorage } from '../achievementSlug'
import {
  auctionQuestKeysMatchWikiEntry,
  buildWikiQuestEntryByAuctionKeyMap,
  canonicalWikiQuestSlugForAuctionKey,
  questPopulationPctForWikiEntry,
  wikiQuestStorageKeys,
} from './questCatalogLookup'
import type { PublicWikiCatalog, QuestCatalogEntry } from './wikiCatalogTypes'

const iceIslandsQuest: QuestCatalogEntry = {
  slug: achievementSlugForStorage('The Ice Islands Quest'),
  name: 'The Ice Islands Quest',
  premium: null,
  lvl: null,
  lvlrec: null,
  location: null,
  legend: null,
  reward: null,
  type: null,
  aka: null,
  implemented: null,
  time: null,
  timealloc: null,
}

describe('wikiQuestStorageKeys', () => {
  it('includes Tibia short title slug when the wiki name ends with Quest', () => {
    const keys = wikiQuestStorageKeys(iceIslandsQuest)
    expect(keys).toContain('the_ice_islands_quest')
    expect(keys).toContain('the_ice_islands')
  })
})

describe('questPopulationPctForWikiEntry', () => {
  it('reads rarity keyed by auction slug when wiki row uses _quest slug', () => {
    const pct = questPopulationPctForWikiEntry(
      { the_ice_islands: 12.5, the_ice_islands_quest: 0 },
      iceIslandsQuest,
    )
    expect(pct).toBe(12.5)
  })
})

describe('buildWikiQuestEntryByAuctionKeyMap', () => {
  it('resolves auction quest key to wiki entry', () => {
    const catalog: PublicWikiCatalog = {
      achievements: [],
      bestiary: [],
      bosstiary: [],
      outfits: [],
      mounts: [],
      items: [],
      quests: [iceIslandsQuest],
      updates: [],
    }
    const m = buildWikiQuestEntryByAuctionKeyMap(catalog)
    expect(m.get('the_ice_islands')).toEqual(iceIslandsQuest)
    expect(canonicalWikiQuestSlugForAuctionKey('the_ice_islands', m)).toBe('the_ice_islands_quest')
  })
})

describe('auctionQuestKeysMatchWikiEntry', () => {
  it('matches auction short key against wiki quest', () => {
    const lower = new Set(['the_ice_islands'])
    expect(auctionQuestKeysMatchWikiEntry(lower, iceIslandsQuest)).toBe(true)
  })
})
