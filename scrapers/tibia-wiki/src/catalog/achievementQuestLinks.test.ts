import { describe, expect, it } from 'bun:test'
import { getPublicWikiCatalog } from '../publicCatalog'
import {
  buildAchievementQuestLinkMaps,
  categoryFromLinkedQuests,
  linkedQuestSlugsForAchievement,
} from './achievementQuestLinks'

describe('achievementQuestLinks', () => {
  const catalog = getPublicWikiCatalog()
  const maps = buildAchievementQuestLinkMaps(catalog)

  it('links Loyal Subject to Kingsday MWC quest', () => {
    const loyal = catalog.achievements.find((a) => a.slug === 'loyal_subject')
    expect(loyal?.achievementId).toBeTruthy()
    const slugs = maps.achievementIdToQuestSlugs.get(loyal!.achievementId!)
    expect(slugs?.some((s) => s.includes('kingsday'))).toBe(true)
  })

  it('refines category from linked mwc quest', () => {
    const loyal = catalog.achievements.find((a) => a.slug === 'loyal_subject')
    expect(loyal?.category).toBe('mini_world_change')
  })

  it('resolves quest from spoiler wiki link', () => {
    const index = new Map<string, string>()
    for (const q of catalog.quests) index.set(q.name.toLowerCase(), q.slug)
    const slugs = linkedQuestSlugsForAchievement(
      {
        spoiler: 'Say hello during [[Kingsday Mini World Change]].',
        description: null,
      },
      index,
      catalog,
    )
    expect(slugs.length).toBeGreaterThan(0)
  })

  it('categoryFromLinkedQuests prefers mwc', () => {
    const kingsday = catalog.quests.find((q) => q.name.includes('Kingsday Mini World Change'))
    expect(kingsday).toBeTruthy()
    expect(
      categoryFromLinkedQuests([kingsday!.slug], catalog, 'misc'),
    ).toBe('mini_world_change')
  })
})
