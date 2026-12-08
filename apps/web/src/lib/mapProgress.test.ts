import { describe, expect, test } from 'bun:test'
import { testCatalog } from '../data/catalog.fixtures'
import type { Character } from '../data/characters'
import { subareaGrid, type AreasFile, type MapSubarea } from '../data/areas'
import type { SpawnsFile } from '../data/spawns'
import { huntingSpots, mapProgress, subareaPoints } from './mapProgress'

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

  test('says where the character is with each creature', () => {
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

  const sub = (id: number, x: number, creatures: [string, number][]): MapSubarea => ({
    id,
    name: `Place ${id}`,
    area: 1,
    label: null,
    origin: [x, 100, 7],
    runs: Array.from({ length: 32 }, (_, row) => [row, 0, 32]).flat(),
    creatures,
  })
  // Two 32×32 subareas side by side: one with a finished rat, one with a bear and a panther.
  const subs = [sub(1, 0, [['rat', 4]]), sub(2, 32, [['bear', 3], ['panther', 1]])]
  const areas = { subareas: subs } as AreasFile

  test('counts the charm points a subarea still holds, very rare creatures aside', () => {
    const points = subareaPoints(areas, p)
    expect(points.has(1)).toBe(false)
    expect(points.get(2)).toBe(25)
  })

  test('ranks spots by charm points per hour, underground ones under their subarea', () => {
    const spawns: SpawnsFile = {
      source: '',
      cell: 16,
      spawns: {
        rat: [[0, 100, 7, 5]],
        bear: [[32, 100, 7, 2], [48, 100, 7, 2], [0, 100, 8, 1]],
        // Under subarea 1, on floor 8: wolves and a stray single bear (too few to count there).
        wolf: [[0, 100, 8, 4]],
        panther: [[32, 100, 7, 1]],
      },
    }
    const spots = huntingSpots(spawns, subareaGrid(subs), p)
    expect(spots.map((s) => [s.sub, s.z, s.creatures.map((x) => x.key)])).toEqual([
      [1, 8, ['wolf']],
      [2, 7, ['bear']],
    ])
    expect(spots[1]!.gain).toBe(25)
    expect(spots[1]!.at).toEqual([32, 100])
  })
})
