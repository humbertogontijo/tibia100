import { describe, expect, test } from 'bun:test'
import {
  bossMaxPoints,
  bossPointsAt,
  charmPointsFor,
  completionRatio,
  echoPointsFor,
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

  test('ratio matches the GuildStats breakdown it was defined from', () => {
    // Example from GuildStats' tooltip: 6,835 + 0 + 11,590 + 3,800 over 27,800 + 39,079 + 15,330 + 10,600.
    const have = { boss: 6835, charm: 0, achievements: 11590, titles: 3800 }
    const max = { boss: 27800, charm: 39079, achievements: 15330, titles: 10600 }
    expect(completionRatio(have, max)).toBeCloseTo(22225 / 92809, 6)
  })
})
