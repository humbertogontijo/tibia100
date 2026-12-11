import { describe, expect, test } from 'bun:test'
import { lookForMonster, type MonsterLooks } from './outfitRender'

describe('lookForMonster', () => {
  const looks: MonsterLooks = {
    bestiary: { rat: [21, 0, 0, 0, 0, 0] },
    bosstiary: {},
    race: {
      '227': [227, 0, 0, 0, 0, 0],
      '213': [213, 0, 0, 0, 0, 0],
    },
  }

  test('prefers the catalog key when present', () => {
    expect(lookForMonster(looks, 'bestiary', { key: 'rat', gid: 21 })).toEqual([21, 0, 0, 0, 0, 0])
  })

  test('falls back to race id for wiki variants without a key entry', () => {
    expect(lookForMonster(looks, 'bestiary', { key: 'butterflyblue', gid: 227 })).toEqual([
      227, 0, 0, 0, 0, 0,
    ])
    expect(lookForMonster(looks, 'bestiary', { key: 'butterflypurple', gid: 213 })).toEqual([
      213, 0, 0, 0, 0, 0,
    ])
  })
})
