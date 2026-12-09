import { describe, expect, test } from 'bun:test'
import type { Catalog } from '../data/catalog'
import { testCatalog } from '../data/catalog.fixtures'
import { withAchievementUnlocks, type Character } from '../data/characters'
import { completionOf, maxParts } from './completion'
import { achievementPlan, outfitPlan } from './planner'
import { blockedAchievements, outfitExclusions, resetOnlyCount, resetOnlyPoints } from './questChoices'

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
    ach('166', 'Yalahari of Wisdom', 2),
    ach('167', 'Yalahari of Power', 2),
  ]
  const outfit = [
    { key: 'nightmare', name: 'Nightmare', unlocks: [{ ach: '150', addons: 3 }] },
    { key: 'brotherhood', name: 'Brotherhood', unlocks: [{ ach: '149', addons: 3 }] },
    { key: 'yalaharian', name: 'Yalaharian', addonRule: 'one', unlocks: [{ ach: '166', addons: 1 }, { ach: '167', addons: 2 }] },
  ]
  const raw = {
    achievement,
    bestiary: [],
    bosstiary: [],
    quest: [],
    outfit,
    mount: [],
    title: [],
    population: { achievement: 100, bestiary: 100, bosstiary: 100, quest: 100, outfit: 100, mount: 100 },
  }
  return testCatalog(raw)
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
    // Points: Djinn 3 of 6; Dreamer's 15 of 30; Yalahari 2 of 4.
    expect(resetOnlyPoints(cat)).toBe(3 + 15 + 2)
    // Counts: one achievement per Djinn and Yalahari side, three per Dreamer's side.
    expect(resetOnlyCount(cat)).toBe(1 + 3 + 1)
    expect(maxParts(cat).achievements).toBe(11 - 5)
    expect(maxParts(cat, true).achievements).toBe(11)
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
    expect(r.max.achievements).toBe(6 + 1)
    expect(r.exact).toBeCloseTo(2 / 7, 6)
    expect(r.ratio).toBe(0.29)
  })
})

describe('quest side outfits', () => {
  const cat = catalog()
  const bothDreamers = ['150', '149']

  test('both sides held and no outfit worn: neither outfit is added without a pick', () => {
    const u = withAchievementUnlocks(cat, character(bothDreamers))
    expect(u.next.outfit).toEqual({})
  })

  test('the picked side gets its outfit and the other one is taken off', () => {
    const c = { ...character(bothDreamers), outfit: { nightmare: 3 } }
    const u = withAchievementUnlocks(cat, c, { dreamers_challenge: 1 })
    expect(u.next.outfit).toEqual({ brotherhood: 3 })
    expect(u.removedOutfits).toEqual([{ key: 'nightmare', from: 3, to: undefined }])
  })

  test('without a pick the worn side is kept', () => {
    const c = { ...character(bothDreamers), outfit: { brotherhood: 3 } }
    expect(withAchievementUnlocks(cat, c).next.outfit).toEqual({ brotherhood: 3 })
  })

  test('one side only: its outfit is added as before', () => {
    expect(withAchievementUnlocks(cat, character(['150', '11'])).next.outfit).toEqual({ nightmare: 3 })
  })

  test('Yalaharian keeps only the picked addon', () => {
    const c = { ...character(['166', '167']), outfit: { yalaharian: 1 } }
    expect(withAchievementUnlocks(cat, c).next.outfit).toEqual({ yalaharian: 1 })
    expect(withAchievementUnlocks(cat, c, { yalahar_addon: 0 }).next.outfit).toEqual({ yalaharian: 2 }) // side 0: Power
  })

  test('switching to the other side takes the old outfit or addon off', () => {
    expect(withAchievementUnlocks(cat, { ...character(['167']), outfit: { yalaharian: 1 } }).next.outfit).toEqual({ yalaharian: 2 })
    expect(withAchievementUnlocks(cat, { ...character(['166']), outfit: { yalaharian: 3 } }).next.outfit).toEqual({ yalaharian: 1 })
    expect(withAchievementUnlocks(cat, { ...character(['149']), outfit: { nightmare: 3 } }).next.outfit).toEqual({ brotherhood: 3 })
  })

  test('no proof of either side leaves the outfits alone', () => {
    const c = { ...character(['11']), outfit: { nightmare: 3, yalaharian: 3 } }
    expect(withAchievementUnlocks(cat, c).next.outfit).toEqual({ nightmare: 3, yalaharian: 3 })
  })
})

describe('outfits that exclude each other', () => {
  const cat = catalog()
  const plan = (c: Character) => outfitPlan(cat, c).map((i) => i.key)

  test('the maximum counts one of Nightmare and Brotherhood, resets or not', () => {
    const c = character([])
    expect(completionOf(cat, c, ['outfits']).max.outfits).toBe(2)
    expect(completionOf(cat, c, ['outfits'], true).max.outfits).toBe(2)
  })

  test('owning Brotherhood blocks Nightmare, even after a reset gives its achievements', () => {
    const c = { ...character(['149', '150']), outfit: { brotherhood: 0 } }
    const ex = outfitExclusions(cat, c)
    expect([...ex.blocked.keys()]).toEqual(['nightmare'])
    expect(ex.blocked.get('nightmare')!.taken).toEqual(['Brotherhood'])
    expect(plan(c)).not.toContain('nightmare')
    expect(plan(c)).toContain('brotherhood')
  })

  test('before taking a side both stay in the plan, each naming the other', () => {
    const c = character([])
    expect(plan(c)).toEqual(expect.arrayContaining(['nightmare', 'brotherhood']))
    expect(outfitExclusions(cat, c).open.get('nightmare')).toEqual(['Brotherhood'])
  })

  test('the Yalaharian is on both sides of its choice: its addon rule handles it, not this', () => {
    const ex = outfitExclusions(cat, { ...character([]), outfit: { yalaharian: 1 } })
    expect(ex.blocked.has('yalaharian')).toBe(false)
    expect(ex.open.has('yalaharian')).toBe(false)
  })

  test('both outfits complete (bad data) never put the score over 100%', () => {
    const c = { ...character([]), outfit: { nightmare: 3, brotherhood: 3, yalaharian: 1 } }
    const r = completionOf(cat, c, ['outfits'])
    expect(r.max.outfits).toBe(3)
    expect(r.have.outfits).toBe(3)
  })

  test('marking the other side out of reach does not take it out twice', () => {
    const c = { ...character([]), outfit: { brotherhood: 0 }, unobtainable: ['nightmare'] }
    expect(completionOf(cat, c, ['outfits']).max.outfits).toBe(2)
  })
})
