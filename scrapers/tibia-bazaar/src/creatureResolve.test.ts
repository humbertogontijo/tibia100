import { describe, expect, test } from 'bun:test'
import {
  canonicalizeCreatureKey,
  resolveBestiaryProgress,
  resolveBosstiaryProgress,
  creatureVariantGroup,
} from './creatureResolve.ts'

describe('canonicalizeCreatureKey', () => {
  test('maps 1:1 wiki disambiguators', () => {
    expect(canonicalizeCreatureKey('bestiary', 'fish')).toBe('fishcreature')
    expect(canonicalizeCreatureKey('bestiary', 'monk')).toBe('monkcreature')
    expect(canonicalizeCreatureKey('bestiary', 'northernpike')).toBe('northernpikecreature')
    expect(canonicalizeCreatureKey('bestiary', 'sabretooth')).toBe('sabretoothcreature')
    expect(canonicalizeCreatureKey('bosstiary', 'owin')).toBe('owincreature')
    expect(canonicalizeCreatureKey('bosstiary', 'phosphorus')).toBe('phosphorusfinal')
  })

  test('leaves ordinary and already-canonical keys alone', () => {
    expect(canonicalizeCreatureKey('bestiary', 'rat')).toBe('rat')
    expect(canonicalizeCreatureKey('bestiary', 'fishcreature')).toBe('fishcreature')
    expect(canonicalizeCreatureKey('bestiary', 'butterfly')).toBe('butterfly')
  })
})

describe('creatureVariantGroup', () => {
  test('lists butterfly / horse / nomad variants by race id', () => {
    expect(creatureVariantGroup('bestiary', 'butterfly')).toEqual([
      'butterflypurple',
      'butterflyblue',
      'butterflyred',
    ])
    expect(creatureVariantGroup('bestiary', 'horse')).toEqual(['horsegrey', 'horsebrown', 'horsetaupe'])
    expect(creatureVariantGroup('bestiary', 'nomad')).toEqual(['nomadbasic', 'nomadblue', 'nomadfemale'])
    expect(creatureVariantGroup('bestiary', 'fish')).toBeNull()
  })
})

describe('resolveBestiaryProgress', () => {
  test('aliases Fish and keeps one progress', () => {
    expect(resolveBestiaryProgress([{ name: 'Fish', step: 2, kills: 16, mastery: 0 }])).toEqual({
      fishcreature: [2, 16, 0],
    })
  })

  test('assigns duplicate Butterfly rows to the three wiki variants', () => {
    const out = resolveBestiaryProgress([
      { name: 'Butterfly', step: 4, kills: 151, mastery: 0 },
      { name: 'Butterfly', step: 4, kills: 41, mastery: 0 },
      { name: 'Butterfly', step: 3, kills: 19, mastery: 0 },
    ])
    expect(out).toEqual({
      butterflypurple: [4, 151, 0],
      butterflyblue: [4, 41, 0],
      butterflyred: [3, 19, 0],
    })
  })

  test('keeps the Echo Warden column when the page has it', () => {
    expect(
      resolveBestiaryProgress([
        { name: 'Bat', step: 4, kills: 1359, mastery: 1, echo: 1 },
        { name: 'Rat', step: 1, kills: 3, mastery: 0, echo: 0 },
      ]),
    ).toEqual({ bat: [4, 1359, 1, 1], rat: [1, 3, 0, 0] })
  })
})

describe('resolveBosstiaryProgress', () => {
  test('aliases Owin', () => {
    expect(resolveBosstiaryProgress([{ name: 'Owin', step: 3, kills: 10 }])).toEqual({
      owincreature: [3, 10],
    })
  })
})
