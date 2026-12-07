import { describe, expect, test } from 'bun:test'
import {
  BAZAAR_SLUG_FILTER_LIMIT,
  parseBazaarKeyFilterList,
  parseBazaarSlugFilterList,
  parseRarityCuratedFilterList,
  serializeBazaarSlugList,
  serializeRarityCuratedList,
} from './bazaarListQuery'

describe('parseBazaarSlugFilterList', () => {
  test('dedupes, sorts, caps', () => {
    expect(parseBazaarSlugFilterList('b,a,a')).toEqual(['a', 'b'])
    const many = Array.from({ length: 30 }, (_, i) => `s${i}`).join(',')
    expect(parseBazaarSlugFilterList(many).length).toBe(BAZAAR_SLUG_FILTER_LIMIT)
  })

  test('decodeUri parses percent-encoding in each segment', () => {
    expect(parseBazaarSlugFilterList('a%2Db', { decodeUri: true })).toEqual(['a-b'])
  })

  test('without decodeUri keeps slug tokens', () => {
    expect(parseBazaarSlugFilterList('Foo-Bar')).toEqual(['foo-bar'])
  })
})

describe('serializeBazaarSlugList', () => {
  test('round-trips with parse (no decode)', () => {
    const slugs = ['Z', 'a', 'a']
    const s = serializeBazaarSlugList(slugs)
    expect(parseBazaarSlugFilterList(s)).toEqual(['a', 'z'])
  })
})

describe('parseBazaarKeyFilterList', () => {
  test('preserves case and sorts', () => {
    expect(parseBazaarKeyFilterList('Foo Bar, baz')).toEqual(['baz', 'Foo Bar'])
  })
})

describe('parseRarityCuratedFilterList', () => {
  test('splits domain:key with extra colons in key', () => {
    expect(parseRarityCuratedFilterList('outfit:128:3')).toEqual([
      { domain: 'outfit', key: '128:3' },
    ])
  })

  test('serializes round-trip with encode', () => {
    const entries = [{ domain: 'quest' as const, key: 'A, Story' }]
    const s = serializeRarityCuratedList(entries)
    expect(parseRarityCuratedFilterList(s, { decodeUri: true })).toEqual(entries)
  })
})
