import { describe, expect, test } from 'bun:test'
import type { AnyEntry, Metric } from '../data/catalog'
import { byDone, byGrade, gameOrder, titleOrder } from './gameOrder'

const row = (entry: Partial<AnyEntry> & { name: string }, owned = false) => ({
  entry: { key: entry.name, holders: null, ...entry } as AnyEntry,
  owned,
})
const names = (rows: ReturnType<typeof row>[], cmp: (a: ReturnType<typeof row>, b: ReturnType<typeof row>) => number) =>
  [...rows].sort(cmp).map((r) => r.entry.name)
const game = (m: Metric, sex: 'male' | 'female' = 'male') => gameOrder(m, sex)

describe('gameOrder', () => {
  test('achievements by name, case-sensitive like the client', () => {
    expect(names([row({ name: 'beta' }), row({ name: 'Zeta' }), row({ name: 'Alpha' })], game('achievement'))).toEqual([
      'Alpha',
      'Zeta',
      'beta',
    ])
  })

  test('bosstiary: killed bosses first, then by name', () => {
    expect(names([row({ name: 'A' }), row({ name: 'C' }, true), row({ name: 'B' }, true)], game('bosstiary'))).toEqual([
      'B',
      'C',
      'A',
    ])
  })

  test('bestiary: by class, then by name', () => {
    const rows = [row({ name: 'Rat', class: 'Mammal' } as never), row({ name: 'Bat', class: 'Mammal' } as never), row({ name: 'Wasp', class: 'Bird' } as never)]
    expect(names(rows, game('bestiary'))).toEqual(['Wasp', 'Bat', 'Rat'])
  })

  test('bestiary: by race id within a class, as the Cyclopedia lists it', () => {
    const rows = [
      row({ name: 'Bog Frog', class: 'Amphibic', race: 738 } as never),
      row({ name: 'Toad', class: 'Amphibic', race: 262 } as never),
      row({ name: 'Makara', class: 'Amphibic', race: 2262 } as never),
      row({ name: 'Azure Frog', class: 'Amphibic', race: 268 } as never),
      row({ name: 'Filth Toad', class: 'Amphibic', race: 735 } as never),
    ]
    expect(names(rows, game('bestiary'))).toEqual(['Toad', 'Azure Frog', 'Filth Toad', 'Bog Frog', 'Makara'])
  })

  test("outfits by the character's sex's look type", () => {
    const rows = [row({ name: 'X', male: 300, female: 100 } as never), row({ name: 'Y', male: 200, female: 400 } as never)]
    expect(names(rows, game('outfit'))).toEqual(['Y', 'X'])
    expect(names(rows, game('outfit', 'female'))).toEqual(['X', 'Y'])
  })

  test('mounts by look type', () => {
    expect(names([row({ name: 'B', ids: ['900'] } as never), row({ name: 'A', ids: ['1000'] } as never)], game('mount'))).toEqual(['B', 'A'])
  })
})

test('byGrade: highest grade first, then name', () => {
  const rows = [row({ name: 'B', grade: 1 } as never), row({ name: 'A', grade: 1 } as never), row({ name: 'C', grade: 3 } as never), row({ name: 'D', grade: null } as never)]
  expect(names(rows, byGrade)).toEqual(['C', 'A', 'B', 'D'])
})

test('byDone keeps completed together, by name within', () => {
  const rows = [row({ name: 'B' }, true), row({ name: 'C' }), row({ name: 'A' }, true)]
  expect(names(rows, byDone(true))).toEqual(['A', 'B', 'C'])
  expect(names(rows, byDone(false))).toEqual(['C', 'A', 'B'])
})

test('titleOrder ignores case', () => {
  expect([{ name: 'beta' }, { name: 'Alpha' }, { name: 'Gamma' }].sort(titleOrder).map((x) => x.name)).toEqual(['Alpha', 'beta', 'Gamma'])
})
