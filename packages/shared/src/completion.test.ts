import { describe, expect, test } from 'bun:test'
import {
  guildstatsRatio,
  outfitItems,
  outfitMaxItems,
  bossMaxPoints,
  bossPointsAt,
  charmPointsFor,
  completionPercent,
  completionRatio,
  echoPointsFor,
  partWeights,
} from './completion'

describe('completion rules', () => {
  test('charm points by difficulty, doubled for very rare creatures', () => {
    expect(charmPointsFor('Harmless')).toBe(1)
    expect(charmPointsFor('Medium')).toBe(25)
    expect(charmPointsFor('Medium', true)).toBe(50)
    expect(charmPointsFor('Challenging')).toBe(100)
    expect(charmPointsFor(null)).toBe(0)
  })

  test('echo warden bonus by difficulty', () => {
    expect(echoPointsFor('Trivial')).toBe(2)
    expect(echoPointsFor('Challenging')).toBe(30)
  })

  test('boss points accumulate per step (5+15+30 for Bane, 10+30+60 otherwise)', () => {
    expect([0, 1, 2, 3].map((s) => bossPointsAt('Bane', s))).toEqual([0, 5, 20, 50])
    expect([0, 1, 2, 3].map((s) => bossPointsAt('Nemesis', s))).toEqual([0, 10, 40, 100])
    expect(bossMaxPoints('Archfoe')).toBe(100)
    expect(bossPointsAt('Unknown', 3)).toBe(0)
  })

  const zero = { achievements: 0, charm: 0, boss: 0, animus: 0, echo: 0, outfits: 0, mounts: 0, quests: 0, titles: 0 }

  test('the score is the plain average of the counted categories', () => {
    const max = { ...zero, charm: 1000, boss: 500, titles: 10, mounts: 0 }
    const have = { ...zero, charm: 500, boss: 500, titles: 1 }
    // Mounts have nothing available, so they're skipped.
    expect(completionRatio(have, max)).toBeCloseTo((0.5 + 1 + 0.1) / 3, 6)
    expect(completionRatio(have, max, ['charm', 'titles'])).toBeCloseTo(0.3, 6)
    expect(completionRatio(have, max, ['mounts'])).toBe(0)
    // Every category weighs the same.
    const w = partWeights()
    expect(new Set(Object.values(w))).toEqual(new Set([1 / 9]))
    expect(partWeights(['charm', 'boss']).charm).toBe(1 / 2)
  })

  test("the shown percent is Tibia Draptor's: rounded per category, then overall", () => {
    // Zero Curse on tibiadraptor.com (2026-12-07): 8%.
    const max = { achievements: 583, charm: 845, boss: 321, animus: 845, echo: 752, outfits: 67, mounts: 84, quests: 135, titles: 113 }
    const have = { achievements: 376, charm: 29, boss: 2, animus: 4, echo: 3, outfits: 1, mounts: 2, quests: 1, titles: 4 }
    expect(completionPercent(have, max)).toBe(8)
    // Unrounded it would be 9%.
    expect(Math.round(completionRatio(have, max) * 100)).toBe(9)
    // Krathos Yubra: achievements only, 6%.
    expect(completionPercent({ ...zero, achievements: 294 }, max)).toBe(6)
  })

  test('the GuildStats formula reproduces its breakdown', () => {
    // GuildStats' tooltip: 6,835 + 0 + 11,590 + 3,800 over 27,800 + 39,079 + 15,330 + 10,600.
    const have = { boss: 6835, charm: 0, achievements: 1159, titles: 38 }
    const max = { boss: 27800, charm: 39079, achievements: 1533, titles: 106 }
    expect(guildstatsRatio(have, max)).toBeCloseTo(22225 / 92809, 6)
  })

  test('outfit items: the outfit and each addon count one', () => {
    expect(outfitItems(null)).toBe(0)
    expect(outfitItems(0)).toBe(1)
    expect(outfitItems(1)).toBe(2)
    expect(outfitItems(3)).toBe(3)
    expect(outfitMaxItems()).toBe(3)
    // No addons: the outfit alone. Only one addon can be had: either one completes it.
    expect(outfitMaxItems('none')).toBe(1)
    expect(outfitItems(2, 'one')).toBe(2)
    expect(outfitMaxItems('one')).toBe(2)
    // Starting outfits: only the addons count.
    expect(outfitItems(0, undefined, true)).toBe(0)
    expect(outfitItems(3, undefined, true)).toBe(2)
    expect(outfitMaxItems('none', true)).toBe(0)
  })
})
