import { describe, expect, it } from 'bun:test'
import { inferAchievementCategory } from './achievementCategory'

function cat(
  partial: Partial<{
    name: string
    spoiler: string | null
    description: string | null
    relatedpages: string | null
  }>,
) {
  return inferAchievementCategory({
    name: partial.name ?? '',
    spoiler: partial.spoiler ?? null,
    description: partial.description ?? null,
    relatedpages: partial.relatedpages ?? null,
  })
}

describe('inferAchievementCategory', () => {
  it('classifies mini world change before generic world change', () => {
    expect(
      cat({
        relatedpages: '[[Orcsoberfest]], [[Mini World Change]]',
        name: 'Traditionalist',
      }),
    ).toBe('mini_world_change')
  })

  it('classifies world change', () => {
    expect(
      cat({
        relatedpages: '[[The Mage\'s Tower World Change]]',
        name: 'Mageslayer',
      }),
    ).toBe('world_change')
  })

  it('classifies world quest', () => {
    expect(
      cat({
        spoiler: 'Complete [[Soul War World Quest]].',
        name: 'Soul War Veteran',
      }),
    ).toBe('world_quest')
  })

  it('classifies world task', () => {
    expect(cat({ spoiler: 'Finish the World Task chain.', name: 'Tasker' })).toBe('world_task')
  })

  it('classifies cyclopedia map', () => {
    expect(
      cat({
        spoiler: 'Fully explore the cyclopedia map.',
        name: 'Explorer',
      }),
    ).toBe('cyclopedia_map')
  })

  it('classifies bestiary-style cyclopedia completion', () => {
    expect(
      cat({
        description: 'You have fully unlocked 100 hard monsters in the cyclopedia.',
        name: 'Master Hunter',
      }),
    ).toBe('bestiary')
  })

  it('classifies umbral before weapon proficiency when umbral appears', () => {
    expect(
      cat({
        name: 'Umbral Swordsman',
        spoiler: 'You managed to transform your blade into a master state.',
      }),
    ).toBe('umbral')
  })

  it('classifies weapon proficiency', () => {
    expect(
      cat({
        description: 'Your expertise in weaponry reaches new heights.',
        name: 'A Well-Honed Arsenal',
      }),
    ).toBe('weapon_proficiency')
  })

  it('classifies paw and fur society', () => {
    expect(
      cat({
        description: "You've faced each of bosses the Paw and Fur society sent you.",
        name: 'Pwned All Fur',
      }),
    ).toBe('paw_and_fur')
  })

  it('classifies Bigfoot\'s burden', () => {
    expect(cat({ spoiler: 'Complete Bigfoot\'s Burden.', name: 'Burdened' })).toBe(
      'bigfoots_burden',
    )
  })

  it('classifies hive', () => {
    expect(
      cat({
        relatedpages: '[[The Hive]]',
        name: 'Hive Honcho',
      }),
    ).toBe('hive')
  })

  it('classifies outfits from wiki link', () => {
    expect(
      cat({
        spoiler: 'Obtainable by getting both addons of [[Brotherhood of Bones Outfits]].',
        name: 'Skull and Bones',
      }),
    ).toBe('outfits')
  })

  it('classifies mounts', () => {
    expect(
      cat({
        spoiler: 'Obtainable by taming a mount.',
        name: 'You Got Horse Power',
      }),
    ).toBe('mounts')
  })

  it('classifies raid', () => {
    expect(cat({ spoiler: 'Survive a boss raid on your world.', name: 'Raider' })).toBe('raid')
  })

  it('classifies generic quest completion', () => {
    expect(
      cat({
        spoiler: 'Obtainable by completing the Demon Oak Quest.',
        name: 'Herbicide',
      }),
    ).toBe('quest')
  })

  it('falls back to misc', () => {
    expect(cat({ name: 'Unknown', spoiler: 'Some vague text without strong signals.' })).toBe(
      'misc',
    )
  })
})
