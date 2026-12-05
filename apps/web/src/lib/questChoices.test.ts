import { describe, expect, test } from 'bun:test'
import { normalizeLookup, type Catalog, type SiteCatalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { achievementPlan, completionOf, maxParts } from './completion'
import { blockedAchievements, resetOnlyPoints } from './questChoices'

const ach = (key: string, name: string, points: number) => ({ key, name, holders: 10, points, grade: 1, secret: false, category: 'quest' })

function catalog(): Catalog {
  const achievement = [
    ach('1', 'First', 5),
    ach('32', 'Efreet Ally', 3),
    ach('31', 'Marid Ally', 3),
    ach('10', 'Nightmare Knight', 1),
    ach('150', 'Nightmare Walker', 6),
    ach('9', 'Lord Protector', 8),
    ach('11', 'Bone Brother', 1),
    ach('149', 'Skull and Bones', 6),
    ach('8', 'Dread Lord', 8),
  ]
  const raw = {
    achievement,
    bestiary: [],
    bosstiary: [],
    quest: [],
    outfit: [],
    mount: [],
    title: [],
    population: { achievement: 100, bestiary: 100, bosstiary: 100, quest: 100, outfit: 100, mount: 100 },
  } as unknown as SiteCatalog
  const index = {} as Catalog['index']
  const byName = {} as Catalog['byName']
  for (const m of ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount'] as const) {
    const list = raw[m] as { key: string; name: string }[]
    ;(index as Record<string, Map<string, unknown>>)[m] = new Map(list.map((e) => [e.key, e]))
    ;(byName as Record<string, Map<string, string>>)[m] = new Map(list.map((e) => [normalizeLookup(e.name), e.key]))
  }
  return { ...raw, title: [], titleIndex: new Map(), index, byName }
}

function character(achievement: string[]): Character {
  return {
    id: 'x',
    name: 'Tester',
    world: 'Antica',
    vocation: 'Knight',
    level: 100,
    sex: 'male',
    source: { kind: 'manual' },
    achievement,
    bestiary: [],
    bosstiary: [],
    quest: [],
    mount: [],
    outfit: {},
    createdAt: '',
    updatedAt: '',
  }
}

describe('quest choices', () => {
  const cat = catalog()

  test('the maximum counts one side per choice unless resets count', () => {
    // Djinn: 3 of 6; Dreamer's: 15 of 30.
    expect(resetOnlyPoints(cat)).toBe(3 + 15)
    expect(maxParts(cat).achievements).toBe(5 + 3 + 15)
    expect(maxParts(cat, true).achievements).toBe(5 + 6 + 30)
  })

  test('taking a side blocks the whole other side', () => {
    const blocked = blockedAchievements(cat, ['10', '32'])
    expect([...blocked.keys()].sort()).toEqual(['11', '149', '31', '8'])
    expect(blocked.get('8')).toMatchObject({ quest: "Dreamer's Challenge Quest", taken: ['Nightmare Knight'] })
  })

  test('the planner hides blocked achievements unless resets count', () => {
    const c = character(['32'])
    expect(achievementPlan(cat, c).map((i) => i.key)).not.toContain('31')
    const withResets = achievementPlan(cat, c, true).find((i) => i.key === '31')!
    expect(withResets.note).toBe('Quest reset')
    // An open choice is listed, with what it rules out.
    expect(achievementPlan(cat, c).find((i) => i.key === '9')!.effort).toContain('rules out Bone Brother')
  })

  test('holding both sides raises the maximum instead of passing 100%', () => {
    const r = completionOf(cat, character(['32', '31']), ['achievements'])
    expect(r.max.achievements).toBe(5 + 6 + 15)
    expect(r.ratio).toBeCloseTo(6 / 26, 6)
  })
})
