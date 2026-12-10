import { describe, expect, test } from 'bun:test'
import { testCatalog } from '../data/catalog.fixtures'
import type { Character } from '../data/characters'
import { killThresholds } from '../data/characterFile'
import { applyEdit } from './entryEdit'

const catalog = testCatalog({
  bestiary: [{ key: 'rat', name: 'Rat', holders: 1, class: 'Mammal', difficulty: 'Harmless' }],
  outfit: [{ key: 'citizen', name: 'Citizen', holders: 1, addons: [0, 0, 0] }],
  mount: [{ key: 'horse', name: 'Horse', holders: 1 }],
  title: [{ key: 'hero', name: 'Hero', holders: 1, permanent: true }],
})

const character = (patch: Partial<Character> = {}): Character => ({
  id: 'x',
  name: 'Tester',
  world: 'Antica',
  vocation: 'Knight',
  level: 60,
  sex: 'male',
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
})

describe('applyEdit', () => {
  test('ticking a monster completes it; unticking takes it off the list', () => {
    const on = applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'has', on: true })
    expect(on.bestiary).toEqual(['rat'])
    expect(on.steps?.bestiary?.rat).toBe(4)
    const off = applyEdit(catalog, on, 'bestiary', 'rat', { kind: 'has', on: false })
    expect(off.bestiary).toEqual([])
  })

  test('a step keeps the monster listed at that step', () => {
    const c = applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'step', step: 2 })
    expect(c.bestiary).toEqual(['rat'])
    expect(c.steps?.bestiary?.rat).toBe(2)
  })

  test("a step fills the kills up to its minimum, and never lowers them", () => {
    const th = killThresholds(catalog, 'bestiary', 'rat')!
    const c = applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'step', step: 3 })
    expect(c.kills?.bestiary?.rat).toBe(th[1])
    expect(c.steps?.bestiary?.rat).toBe(3)
    expect(applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'step', step: 1 }).kills?.bestiary?.rat).toBe(1)
    const more = character({ bestiary: ['rat'], kills: { bestiary: { rat: th[1] + 5 } } })
    expect(applyEdit(catalog, more, 'bestiary', 'rat', { kind: 'step', step: 3 }).kills?.bestiary?.rat).toBe(th[1] + 5)
    // Short of the step: raised to it.
    const few = character({ bestiary: ['rat'], kills: { bestiary: { rat: 1 } } })
    expect(applyEdit(catalog, few, 'bestiary', 'rat', { kind: 'step', step: 4 }).kills?.bestiary?.rat).toBe(th[2])
  })

  test('lowering the step lowers kills that were past it', () => {
    const th = killThresholds(catalog, 'bestiary', 'rat')!
    const done = applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'step', step: 4 })
    expect(done.kills?.bestiary?.rat).toBe(th[2])
    const lower = applyEdit(catalog, done, 'bestiary', 'rat', { kind: 'step', step: 2 })
    expect(lower.kills?.bestiary?.rat).toBe(th[0])
    expect(lower.steps?.bestiary?.rat).toBe(2)
    // Within the step: kept.
    const within = character({ bestiary: ['rat'], kills: { bestiary: { rat: th[0] + 1 } } })
    expect(applyEdit(catalog, within, 'bestiary', 'rat', { kind: 'step', step: 2 }).kills?.bestiary?.rat).toBe(th[0] + 1)
    // Step 0: tracked, no kills.
    expect(applyEdit(catalog, lower, 'bestiary', 'rat', { kind: 'step', step: 0 }).kills?.bestiary?.rat).toBeUndefined()
  })

  test('ticking a monster fills its kills to completion', () => {
    const th = killThresholds(catalog, 'bestiary', 'rat')!
    const c = applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'has', on: true })
    expect(c.kills?.bestiary?.rat).toBe(th[2])
    expect(c.steps?.bestiary?.rat).toBe(4)
  })

  test('an outfit ticked on is the base outfit; addons set its bits', () => {
    const base = applyEdit(catalog, character(), 'outfit', 'citizen', { kind: 'has', on: true })
    expect(base.outfit).toEqual({ citizen: 0 })
    const full = applyEdit(catalog, base, 'outfit', 'citizen', { kind: 'addons', addons: 3 })
    expect(full.outfit).toEqual({ citizen: 3 })
    expect(applyEdit(catalog, full, 'outfit', 'citizen', { kind: 'has', on: false }).outfit).toEqual({})
  })

  test('flags and plain lists toggle their key', () => {
    const c = applyEdit(catalog, character(), 'bestiary', 'rat', { kind: 'flag', field: 'animus', on: true })
    expect(c.animus).toEqual(['rat'])
    expect(applyEdit(catalog, character(), 'mount', 'horse', { kind: 'has', on: true }).mount).toEqual(['horse'])
  })

  test('a title ticked by hand is kept in `title`', () => {
    const c = applyEdit(catalog, character(), 'title', 'hero', { kind: 'has', on: true })
    expect(c.title).toEqual(['hero'])
    expect(applyEdit(catalog, c, 'title', 'hero', { kind: 'has', on: false }).title).toEqual([])
  })
})
