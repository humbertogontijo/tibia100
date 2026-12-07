import { describe, expect, test } from 'bun:test'
import {
  guildstatsRatio,
  outfitItems,
  outfitMaxItems,
  bossMaxPoints,
  bossPointsAt,
  charmPointsFor,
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

  test('the score is the average of the counted categories', () => {
    const zero = { charm: 0, boss: 0, achievements: 0, titles: 0, quests: 0, outfits: 0, mounts: 0, animus: 0 }
    const max = { ...zero, charm: 1000, boss: 500, titles: 10, mounts: 0 }
    const have = { ...zero, charm: 500, boss: 500, titles: 1 }
    // Mounts have nothing available, so they're skipped.
    expect(completionRatio(have, max)).toBeCloseTo((0.5 + 1 + 0.1) / 3, 6)
    expect(completionRatio(have, max, ['charm', 'titles'])).toBeCloseTo(0.3, 6)
    expect(completionRatio(have, max, ['mounts'])).toBe(0)
  })

  test('the score averages each area, then the areas', () => {
    const zero = { charm: 0, boss: 0, achievements: 0, titles: 0, quests: 0, outfits: 0, mounts: 0, animus: 0 }
    const max = { charm: 100, boss: 100, achievements: 100, titles: 10, quests: 10, outfits: 10, mounts: 10, animus: 10 }
    const have = { ...zero, charm: 100, quests: 10 }
    // Bestiary (charm 1, animus 0) ½ · bosses 0 · feats (achievements, titles, quests) ⅓ · collection 0.
    expect(completionRatio(have, max)).toBeCloseTo((1 / 2 + 0 + 1 / 3 + 0) / 4, 6)
    // Every area is a quarter, split between its categories.
    const w = partWeights()
    expect([w.charm, w.animus, w.boss, w.achievements, w.quests, w.outfits]).toEqual([1 / 8, 1 / 8, 1 / 4, 1 / 12, 1 / 12, 1 / 8])
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
    // Leaving animus out makes charm the whole bestiary area.
    expect(partWeights(['charm', 'boss']).charm).toBe(1 / 2)
  })

  test('the GuildStats formula reproduces its breakdown', () => {
    // GuildStats' tooltip: 6,835 + 0 + 11,590 + 3,800 over 27,800 + 39,079 + 15,330 + 10,600.
    const zero = { quests: 0, outfits: 0, mounts: 0, animus: 0 }
    const have = { boss: 6835, charm: 0, achievements: 1159, titles: 38, ...zero }
    const max = { boss: 27800, charm: 39079, achievements: 1533, titles: 106, ...zero }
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
