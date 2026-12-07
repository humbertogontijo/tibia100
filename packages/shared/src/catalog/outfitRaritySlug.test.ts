import { describe, expect, test } from 'bun:test'
import type { OutfitCatalogEntry } from './wikiCatalogTypes'
import {
  auctionOutfitDbTypesForTierFilter,
  buildOutfitTierHolderMapFromAuctionRawCounts,
  expandOutfitRarityQueryKeys,
  normalizeOutfitLookTypeIdForWikiMatch,
  outfitFilterCombinedRarityPct,
  outfitRarityExactCatalogSlugFromLookKey,
  outfitRarityFilterLookKeyFromWikiRow,
  outfitRarityUnionDbPairsForCatalogSlug,
  outfitRarityUnionDbPairsForExactAddonSlug,
  outfitRarityUnionDbPairsForFilterKey,
  outfitRarityWikiRowForLookTypeId,
  parseOutfitExactAddonCatalogSlug,
  parseOutfitRaritySlug,
  splitRawOutfitHolderCountsBySex,
} from './outfitRaritySlug'

const mageSummonerWiki: OutfitCatalogEntry[] = [
  {
    name: 'Mage',
    male_id: '130',
    female_id: '138',
    primarytype: null,
    premium: null,
    achievement: null,
    bought: null,
  },
  {
    name: 'Summoner',
    male_id: '133',
    female_id: '141',
    primarytype: null,
    premium: null,
    achievement: null,
    bought: null,
  },
]

describe('auctionOutfitDbTypesForTierFilter', () => {
  test('tier 0 is any addon state; tier 1–3 follow addon implications', () => {
    expect(auctionOutfitDbTypesForTierFilter(0)).toEqual([0, 1, 2, 3])
    expect(auctionOutfitDbTypesForTierFilter(1)).toEqual([1, 3])
    expect(auctionOutfitDbTypesForTierFilter(2)).toEqual([2, 3])
    expect(auctionOutfitDbTypesForTierFilter(3)).toEqual([3])
  })
})

describe('buildOutfitTierHolderMapFromAuctionRawCounts', () => {
  test('tier 0 sums all types; tier 1 sums type 1 and 3', () => {
    const raw = new Map<string, number>([
      ['430:1', 2],
      ['430:3', 5],
      ['430:0', 10],
    ])
    const m = buildOutfitTierHolderMapFromAuctionRawCounts(raw)
    expect(m.get('430:0')).toBe(17)
    expect(m.get('430:1')).toBe(7)
    expect(m.get('430:3')).toBe(5)
  })
})

describe('normalizeOutfitLookTypeIdForWikiMatch', () => {
  test('strips leading zeros on all-digit ids', () => {
    expect(normalizeOutfitLookTypeIdForWikiMatch('0141')).toBe('141')
    expect(normalizeOutfitLookTypeIdForWikiMatch('141')).toBe('141')
  })
})

describe('outfitRarityFilterLookKeyFromWikiRow', () => {
  test('duplicates single look id for filter slug base', () => {
    const row: OutfitCatalogEntry = {
      name: 'Solo',
      male_id: '900',
      female_id: '',
      primarytype: null,
      premium: null,
      achievement: null,
      bought: null,
    }
    expect(outfitRarityFilterLookKeyFromWikiRow(row)).toBe('900|900')
  })

  test('joins two distinct ids', () => {
    const row = mageSummonerWiki[0]!
    expect(outfitRarityFilterLookKeyFromWikiRow(row)).toBe('130|138')
  })
})

describe('outfitRarityWikiRowForLookTypeId', () => {
  test('matches wiki female_id when input has leading zeros', () => {
    const row = outfitRarityWikiRowForLookTypeId('0141', mageSummonerWiki)
    expect(row?.name).toBe('Summoner')
  })
})

describe('outfitRarityExactCatalogSlugFromLookKey', () => {
  test('resolves leading-zero listing key to exact slug', () => {
    expect(outfitRarityExactCatalogSlugFromLookKey('0141:2', mageSummonerWiki)).toBe(
      '133:2',
    )
  })

  test('addon 3 has no exact slug', () => {
    expect(outfitRarityExactCatalogSlugFromLookKey('130:3', mageSummonerWiki)).toBeNull()
  })
})

describe('parseOutfitRaritySlug', () => {
  test('single look type', () => {
    expect(parseOutfitRaritySlug('128:0')).toEqual({
      lookTypeIds: ['128'],
      tier: 0,
    })
  })

  test('male|female look key', () => {
    expect(parseOutfitRaritySlug('430|431:2')).toEqual({
      lookTypeIds: ['430', '431'],
      tier: 2,
    })
  })

  test('duplicate id filter key', () => {
    expect(parseOutfitRaritySlug('900|900:1')).toEqual({
      lookTypeIds: ['900', '900'],
      tier: 1,
    })
  })
})

describe('splitRawOutfitHolderCountsBySex', () => {
  test('splits male vs female look types', () => {
    const raw = new Map<string, number>([
      ['430:0', 5],
      ['431:0', 3],
    ])
    const wiki = [{ male_id: '430', female_id: '431' }]
    const { male, female } = splitRawOutfitHolderCountsBySex(raw, wiki)
    expect(male.get('430:0')).toBe(5)
    expect(female.get('431:0')).toBe(3)
    expect(female.has('430:0')).toBe(false)
  })
})

describe('outfitRarityUnionDbPairsForCatalogSlug', () => {
  test('dispatches colon exact slugs', () => {
    const pairs = outfitRarityUnionDbPairsForCatalogSlug('130:2', mageSummonerWiki)
    const keys = new Set(pairs.map((p) => `${p.lookTypeId}:${p.type}`))
    expect(keys.has('130:2')).toBe(true)
    expect(keys.has('130:3')).toBe(true)
  })

  test('dispatches filter-tier slugs with pipe look key', () => {
    const pairs = outfitRarityUnionDbPairsForCatalogSlug('130|138:0', mageSummonerWiki)
    const keys = new Set(pairs.map((p) => `${p.lookTypeId}:${p.type}`))
    expect(keys.has('130:0')).toBe(true)
    expect(keys.has('138:0')).toBe(true)
  })
})

describe('outfitRarityUnionDbPairsForExactAddonSlug', () => {
  test('folds type 3 into addon 2', () => {
    const pairs = outfitRarityUnionDbPairsForExactAddonSlug('130:2', mageSummonerWiki)
    const keys = new Set(pairs.map((p) => `${p.lookTypeId}:${p.type}`))
    expect(keys.has('130:2')).toBe(true)
    expect(keys.has('130:3')).toBe(true)
    expect(keys.has('138:2')).toBe(true)
    expect(keys.has('138:3')).toBe(true)
  })

  test('folds type 3 into addon 1', () => {
    const pairs = outfitRarityUnionDbPairsForExactAddonSlug('130:1', mageSummonerWiki)
    const keys = new Set(pairs.map((p) => `${p.lookTypeId}:${p.type}`))
    expect(keys.has('130:1')).toBe(true)
    expect(keys.has('130:3')).toBe(true)
  })

  test('addon 0 is type 0 only', () => {
    const pairs = outfitRarityUnionDbPairsForExactAddonSlug('130:0', mageSummonerWiki)
    expect(pairs).toEqual([
      { lookTypeId: '130', type: 0 },
      { lookTypeId: '138', type: 0 },
    ])
  })
})

describe('outfitRarityUnionDbPairsForFilterKey', () => {
  test('unions male and female look ids for tier filter', () => {
    const pairs = outfitRarityUnionDbPairsForFilterKey('130|138:0', mageSummonerWiki)
    const keys = new Set(pairs.map((p) => `${p.lookTypeId}:${p.type}`))
    expect(keys.has('130:0')).toBe(true)
    expect(keys.has('138:0')).toBe(true)
    expect(keys.has('130:3')).toBe(true)
    expect(keys.has('138:3')).toBe(true)
  })

  test('tier 2 includes raw types 2 and 3', () => {
    const pairs = outfitRarityUnionDbPairsForFilterKey('130|138:2', mageSummonerWiki)
    const typeSet = new Set(pairs.map((p) => `${p.lookTypeId}:${p.type}`))
    expect(typeSet.has('130:2')).toBe(true)
    expect(typeSet.has('130:3')).toBe(true)
    expect(typeSet.has('138:2')).toBe(true)
    expect(typeSet.has('138:3')).toBe(true)
  })

  test('dedupes id|id single-look filter key', () => {
    const wiki: OutfitCatalogEntry[] = [
      {
        name: 'Solo',
        male_id: '900',
        female_id: '',
        primarytype: null,
        premium: null,
        achievement: null,
        bought: null,
      },
    ]
    const pairs = outfitRarityUnionDbPairsForFilterKey('900|900:1', wiki)
    const ids = new Set(pairs.map((p) => p.lookTypeId))
    expect(ids.size).toBe(1)
    expect(pairs.some((p) => p.lookTypeId === '900' && p.type === 1)).toBe(true)
  })
})

describe('expandOutfitRarityQueryKeys', () => {
  test('maps listing look+raw type to catalog slugs (filter 1/2, exact 0)', () => {
    const keys = expandOutfitRarityQueryKeys(['138:0', '130:1'], mageSummonerWiki)
    expect(keys.sort()).toEqual(['130:0', '130|138:1'].sort())
  })

  test('listing type 3 expands to filter-tier :1 and :2', () => {
    const keys = expandOutfitRarityQueryKeys(['138:3'], mageSummonerWiki)
    expect(keys.sort()).toEqual(['130|138:1', '130|138:2'].sort())
  })

  test('female Mage/Summoner tint uses paired outfit filter keys', () => {
    expect(expandOutfitRarityQueryKeys(['138:1'], mageSummonerWiki, 'female').sort()).toEqual(
      ['133|141:1'].sort(),
    )
    expect(expandOutfitRarityQueryKeys(['138:1'], mageSummonerWiki, 'male').sort()).toEqual(
      ['130|138:1'].sort(),
    )
  })
})

describe('parseOutfitExactAddonCatalogSlug', () => {
  test('parses primary:addon', () => {
    expect(parseOutfitExactAddonCatalogSlug('430:2')).toEqual({
      primary: '430',
      rawAddon: 2,
    })
    expect(parseOutfitExactAddonCatalogSlug('130|138:2')).toBeNull()
    expect(parseOutfitExactAddonCatalogSlug('130:3')).toBeNull()
  })
})

describe('outfitFilterCombinedRarityPct', () => {
  test('combined slug reads filter-key population', () => {
    const outfit = { '430|431:0': 8 }
    const wiki: OutfitCatalogEntry[] = [
      {
        name: 'Test',
        male_id: '430',
        female_id: '431',
        primarytype: null,
        premium: null,
        achievement: null,
        bought: null,
      },
    ]
    expect(outfitFilterCombinedRarityPct('430|431:0', outfit, wiki)).toBe(8)
  })

  test('female tint swaps Mage vs Summoner filter slugs', () => {
    const outfit: Record<string, number> = {
      '130|138:0': 10,
      '133|141:0': 20,
    }
    expect(
      outfitFilterCombinedRarityPct('130|138:0', outfit, mageSummonerWiki, 'male'),
    ).toBe(10)
    expect(
      outfitFilterCombinedRarityPct('130|138:0', outfit, mageSummonerWiki, 'female'),
    ).toBe(20)
    expect(
      outfitFilterCombinedRarityPct('133|141:0', outfit, mageSummonerWiki, 'female'),
    ).toBe(10)
  })
})
