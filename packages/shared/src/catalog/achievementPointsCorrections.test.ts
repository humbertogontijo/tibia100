import { describe, expect, test } from 'bun:test'
import { getPublicWikiCatalog } from '../../../../scrapers/tibia-wiki/src/publicCatalog.ts'
import { correctedAchievementPoints } from './achievementPointsCorrections'

describe('achievementPointsCorrections', () => {
  test('fixes known wiki gaps and stale values', () => {
    expect(correctedAchievementPoints('hell_rider', null)).toBe(2)
    expect(correctedAchievementPoints('taskaholic', null)).toBe(6)
    expect(correctedAchievementPoints('workhorse', null)).toBe(3)
    expect(correctedAchievementPoints('pest_control', 7)).toBe(6)
  })

  // The exact in-game cap moves with every game update, so a pinned total breaks on each
  // `wiki:build`. Check what holds across refreshes instead.
  test('catalog points are whole numbers and never fall below the last verified cap', () => {
    const catalog = getPublicWikiCatalog()
    const unreleased = new Set(['notorious_worldsaver', 'smart_thinking', 'stagmeister'])
    let sum = 0
    for (const a of catalog.achievements) {
      // 0 is real: e.g. The More the Merrier lost its points in 2015.
      if (a.points != null) {
        expect(Number.isInteger(a.points) && a.points >= 0).toBe(true)
      }
      if (unreleased.has(a.slug)) continue
      sum += a.points ?? 0
    }
    // In-game cap verified against GuildStats.eu in 2026-03; achievements are only ever added.
    expect(sum).toBeGreaterThanOrEqual(1467)
  })
})
