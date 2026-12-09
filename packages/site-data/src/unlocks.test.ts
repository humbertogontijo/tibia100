import { describe, expect, test } from 'bun:test'
import { achievementUnlocks } from './site/unlocks.ts'

describe('outfit unlocks', () => {
  const { outfitUnlock } = achievementUnlocks()

  test('finishing an outfits quest proves the whole outfit (Rift Warrior)', () => {
    expect(outfitUnlock('Rift Warrior', 'Rift Warrior', 'Quest').unlocks).toEqual([{ ach: '408', addons: 3 }])
  })
})
