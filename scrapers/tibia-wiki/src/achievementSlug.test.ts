import { describe, expect, test } from 'bun:test'

import {
  achievementSlugForStorage,
  dedupeCompendiumAchievementSlugs,
  normalizeAchievementTitleForSlug,
} from './achievementSlug'

describe('normalizeAchievementTitleForSlug', () => {
  test('strips TibiaWiki-style suffix', () => {
    expect(normalizeAchievementTitleForSlug('Fire Devil (Achievement)')).toBe('Fire Devil')
    expect(normalizeAchievementTitleForSlug('Foo (achievement)')).toBe('Foo')
    expect(normalizeAchievementTitleForSlug('Skull\u00a0and\u00a0Bones (Achievement)')).toBe(
      'Skull and Bones',
    )
  })

  test('leaves unrelated titles untouched', () => {
    expect(normalizeAchievementTitleForSlug('A Friend (in need)')).toBe('A Friend (in need)')
    expect(normalizeAchievementTitleForSlug('Bare Title')).toBe('Bare Title')
  })
})

describe('achievementSlugForStorage', () => {
  test('does not strip wiki suffix; normalize name first when building catalog', () => {
    expect(achievementSlugForStorage('Fire Devil (Achievement)')).toBe('fire_devil_achievement')
    expect(
      achievementSlugForStorage(normalizeAchievementTitleForSlug('Fire Devil (Achievement)')),
    ).toBe('fire_devil')
  })
})

describe('dedupeCompendiumAchievementSlugs', () => {
  test('merges duplicates and trims', () => {
    expect(dedupeCompendiumAchievementSlugs(['a', 'a', '  a  ', 'b'])).toEqual(['a', 'b'])
    expect(dedupeCompendiumAchievementSlugs(['  aa ', 'aa'])).toEqual(['aa'])
  })
})
