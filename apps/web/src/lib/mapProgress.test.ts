import { describe, expect, test } from 'bun:test'
import { testCatalog } from '../data/catalog.fixtures'
import type { Character } from '../data/characters'
import { type AreasFile, type MapSubarea } from '../data/areas'
import { mapProgress, subareaHunts } from './mapProgress'
import { TRAVEL_HOURS } from './planner'

const catalog = testCatalog({
  bestiary: [
    { key: 'rat', name: 'Rat', holders: 10, class: 'Mammal', difficulty: 'Harmless' },
    { key: 'wolf', name: 'Wolf', holders: 5, class: 'Mammal', difficulty: 'Easy' },
    { key: 'bear', name: 'Bear', holders: 5, class: 'Mammal', difficulty: 'Medium' },
    { key: 'panther', name: 'Midnight Panther', holders: 1, class: 'Magical', difficulty: 'Medium', rare: true },
  ],
  bosstiary: [{ key: 'zug', name: 'Zugurosh', holders: 3, class: 'Bane' }],
  population: { achievement: 100, bestiary: 100, bosstiary: 100, quest: 100, outfit: 100, mount: 100 },
})

function character(patch: Partial<Character> = {}): Character {
  return {
    id: 'x',
    name: 'Tester',
    world: 'Antica',
    vocation: 'Knight',
    level: 60,
    sex: 'female',
    source: { kind: 'manual' },
    achievement: [],
    bestiary: [],
    bosstiary: [],
    quest: [],
    mount: [],
    outfit: {},
    createdAt: '',
    updatedAt: '',
    ...patch,
  } as Character
}

// A finished rat, a wolf at stage 2, bear and panther not started, Zugurosh at Prowess.
const c = character({ bestiary: ['rat', 'wolf'], steps: { bestiary: { rat: 4, wolf: 2 }, bosstiary: { zug: 1 } }, bosstiary: ['zug'], kills: { bestiary: { wolf: 260 } } })

describe('map progress', () => {
  const p = mapProgress(catalog, c)

  test('says where the character is with each monster', () => {
    expect(p.of('rat').status).toBe('done')
    expect(p.of('wolf')).toEqual({ status: 'started', step: 2, max: 4, kills: 260 })
    expect(p.of('bear').status).toBe('none')
    expect(p.of('zug')).toEqual({ status: 'started', step: 1, max: 3, kills: undefined })
    expect(p.plan.has('rat')).toBe(false)
    expect(p.plan.has('bear')).toBe(true)
  })

  test('is built once per character and catalog', () => {
    expect(mapProgress(catalog, c)).toBe(p)
  })

  const sub = (id: number, x: number, monsters: [string, number][]): MapSubarea => ({
    id,
    name: `Place ${id}`,
    area: 1,
    label: null,
    origin: [x, 100, 7],
    runs: Array.from({ length: 32 }, (_, row) => [row, 0, 32]).flat(),
    monsters,
    size: null,
  })
  // Two 32×32 subareas side by side: one with a finished rat, one with a bear and a panther.
  const subs = [sub(1, 0, [['rat', 4]]), sub(2, 32, [['bear', 3], ['panther', 1]])]
  const areas = { subareas: subs } as AreasFile

  test('counts the charm points a subarea still holds, very rare monsters aside', () => {
    const hunts = subareaHunts(areas, p)
    expect(hunts.has(1)).toBe(false)
    expect(hunts.get(2)?.gain).toBe(25)
  })

  test('one trip per subarea: the travel once, then each monster it holds', () => {
    const bear = p.plan.get('bear')!
    const hours = hunts().get(2)!.hours
    expect(hours).toBeCloseTo(TRAVEL_HOURS + Math.max(0, (bear.hours ?? 0) - TRAVEL_HOURS))
  })
  const hunts = () => subareaHunts(areas, p)
})
