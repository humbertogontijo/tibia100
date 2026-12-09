/**
 * Tibia Draptor lists which achievements exclude each other (`exclusive` in the Draptor import).
 * We model those as quest choices (`QUEST_CHOICE_SPECS`, with sides and reset costs Draptor
 * doesn't have); this fails when Draptor knows a pair we don't, so a new choice gets added here.
 */
import { expect, test } from 'bun:test'
import draptor from '@tibia100/data/tibia-draptor/draptor'
import { QUEST_CHOICE_SPECS } from './questChoices'

/** Draptor still lists these as exclusive, but they no longer are (any character can hold all three). */
const NOT_EXCLUSIVE = new Set(['Berserker', 'Mastermind', 'Sharpshooter'])

type Row = { name: string; exclusive?: string[] }

/** The choice and side of every achievement in a choice. */
const sideOf = new Map(
  QUEST_CHOICE_SPECS.flatMap((spec) => spec.sides.flatMap((names, side) => names.map((n) => [n, { id: spec.id, side }] as const))),
)

test('every pair Draptor marks exclusive is two sides of one quest choice', () => {
  const missing: string[] = []
  for (const a of draptor.achievements as Row[]) {
    for (const b of a.exclusive ?? []) {
      if (NOT_EXCLUSIVE.has(a.name) || NOT_EXCLUSIVE.has(b)) continue
      const x = sideOf.get(a.name)
      const y = sideOf.get(b)
      if (!x || !y || x.id !== y.id || x.side === y.side) missing.push(`${a.name} / ${b}`)
    }
  }
  expect(missing).toEqual([])
})

test('Draptor still lists exclusive groups (the import keeps them)', () => {
  expect((draptor.achievements as Row[]).filter((a) => a.exclusive?.length).length).toBeGreaterThan(10)
})
