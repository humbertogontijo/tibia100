/**
 * Achievements that can't be held together, as Tibia Draptor listed them (frozen on 2026-12-08;
 * kept by hand since). We model those as quest choices (`QUEST_CHOICE_SPECS`, with sides and reset
 * costs); this fails when a group here isn't one, so a new choice gets added. Draptor also listed
 * Berserker, Mastermind and Sharpshooter, but any character can hold all three.
 */
import { expect, test } from 'bun:test'
import { QUEST_CHOICE_SPECS } from './questChoices'

/** Each group: achievements no character holds two of. */
const EXCLUSIVE: readonly (readonly string[])[] = [
  ['Bone Brother', 'Nightmare Knight'],
  ['Dread Lord', 'Lord Protector'],
  ['Efreet Ally', 'Marid Ally'],
  ['Follower of Azerus', 'Follower of Palimuth', 'Turncoat'],
  ['Nightmare Walker', 'Skull and Bones'],
  ['Top AVIN Agent', 'Top CGB Agent', 'Top TBI Agent'],
  ['Truth Be Told', "You Don't Know Jack"],
  ['Yalahari of Power', 'Yalahari of Wisdom'],
]

/** The choice and side of every achievement in a choice. */
const sideOf = new Map(
  QUEST_CHOICE_SPECS.flatMap((spec) => spec.sides.flatMap((names, side) => names.map((n) => [n, { id: spec.id, side }] as const))),
)

test('every exclusive pair is two sides of one quest choice', () => {
  const missing: string[] = []
  for (const group of EXCLUSIVE)
    for (const a of group)
      for (const b of group) {
        if (a >= b) continue
        const x = sideOf.get(a)
        const y = sideOf.get(b)
        if (!x || !y || x.id !== y.id || x.side === y.side) missing.push(`${a} / ${b}`)
      }
  expect(missing).toEqual([])
})
