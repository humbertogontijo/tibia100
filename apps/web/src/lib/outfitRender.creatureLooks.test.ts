import { describe, expect, test } from 'bun:test'
import { lookForCreature, type CreatureLooks } from './outfitRender'

describe('lookForCreature', () => {
  const looks: CreatureLooks = {
    bestiary: { rat: [21, 0, 0, 0, 0, 0] },
    bosstiary: {},
    race: {
      '227': [227, 0, 0, 0, 0, 0],
      '213': [213, 0, 0, 0, 0, 0],
    },
  }

  test('prefers the catalog key when present', () => {
    expect(lookForCreature(looks, 'bestiary', { key: 'rat', race: 21 })).toEqual([21, 0, 0, 0, 0, 0])
  })

  test('falls back to race id for wiki variants without a key entry', () => {
    expect(lookForCreature(looks, 'bestiary', { key: 'butterflyblue', race: 227 })).toEqual([
      227, 0, 0, 0, 0, 0,
    ])
    expect(lookForCreature(looks, 'bestiary', { key: 'butterflypurple', race: 213 })).toEqual([
      213, 0, 0, 0, 0, 0,
    ])
  })
})
