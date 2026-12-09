import { describe, expect, test } from 'bun:test'
import { facetCounts, passes, sortItems, type FilterDef } from './listView'

type Row = { name: string; pct: number; kind: 'a' | 'b'; done: boolean }
const rows: Row[] = [
  { name: 'Cobra', pct: 5, kind: 'a', done: true },
  { name: 'Ape', pct: 5, kind: 'b', done: false },
  { name: 'Bat', pct: 1, kind: 'a', done: false },
]
const names = (xs: Row[]) => xs.map((x) => x.name)
const byPct = (a: Row, b: Row) => a.pct - b.pct
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name)

const defs: Record<string, FilterDef<Row>> = {
  kind: { kind: 'choice', options: ['a', 'b'], match: (x, v) => x.kind === v },
  todo: { kind: 'check', match: (x) => !x.done },
}

describe('sortItems', () => {
  test('ascending, ties by name', () => {
    expect(names(sortItems(rows, byPct, 'asc', byName))).toEqual(['Bat', 'Ape', 'Cobra'])
  })
  test('descending reverses the order but not the tie-break', () => {
    expect(names(sortItems(rows, byPct, 'desc', byName))).toEqual(['Ape', 'Cobra', 'Bat'])
  })
  test('`last` entries stay at the end, in their own order, either way', () => {
    const last = { when: (r: Row) => r.done, compare: byName }
    const more = [...rows, { name: 'Ant', pct: 9, kind: 'a' as const, done: true }]
    expect(names(sortItems(more, byPct, 'asc', byName, last))).toEqual(['Bat', 'Ape', 'Ant', 'Cobra'])
    expect(names(sortItems(more, byPct, 'desc', byName, last))).toEqual(['Ape', 'Bat', 'Ant', 'Cobra'])
  })
  test('leaves the input alone', () => {
    sortItems(rows, byPct, 'desc')
    expect(names(rows)).toEqual(['Cobra', 'Ape', 'Bat'])
  })
})

describe('passes', () => {
  test('off filters let everything through', () => {
    expect(rows.every((r) => passes(r, defs, { kind: '', todo: false }))).toBe(true)
  })
  test('every filter that is on must match', () => {
    expect(names(rows.filter((r) => passes(r, defs, { kind: 'a', todo: true })))).toEqual(['Bat'])
  })
  test('skip ignores one filter', () => {
    expect(names(rows.filter((r) => passes(r, defs, { kind: 'b', todo: true }, 'kind')))).toEqual(['Ape', 'Bat'])
  })
})

describe('facetCounts', () => {
  test('each option counts against the other filters, not its own', () => {
    expect(facetCounts(rows, defs, { kind: 'b', todo: true })).toEqual({
      kind: { a: 1, b: 1 },
      todo: { on: 1 },
    })
  })
  test('with nothing on, plain tallies', () => {
    expect(facetCounts(rows, defs, {})).toEqual({ kind: { a: 2, b: 1 }, todo: { on: 2 } })
  })
})
