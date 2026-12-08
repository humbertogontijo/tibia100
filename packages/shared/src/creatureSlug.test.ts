import { describe, expect, test } from 'bun:test'
import { bareCreatureKey, creatureDisplayName, creatureDisplayNameToSlug } from './creatureSlug'

describe('creatureDisplayName', () => {
  test('strips wiki parentheticals the game does not show', () => {
    expect(creatureDisplayName('Butterfly (Blue)')).toBe('Butterfly')
    expect(creatureDisplayName('Fish (Creature)')).toBe('Fish')
    expect(creatureDisplayName('Phosphorus (Final)')).toBe('Phosphorus')
    expect(creatureDisplayName('Dragon Lord')).toBe('Dragon Lord')
  })
})

describe('bareCreatureKey', () => {
  test('matches bazaar keys for wiki-disambiguated names', () => {
    expect(bareCreatureKey('Butterfly (Blue)')).toBe('butterfly')
    expect(bareCreatureKey('Horse (Grey)')).toBe('horse')
    expect(bareCreatureKey('Fish (Creature)')).toBe('fish')
    expect(bareCreatureKey('Northern Pike (Creature)')).toBe('northernpike')
  })

  test('full slug keeps the parenthetical', () => {
    expect(creatureDisplayNameToSlug('Butterfly (Blue)')).toBe('butterflyblue')
    expect(creatureDisplayNameToSlug('Fish (Creature)')).toBe('fishcreature')
  })
})
