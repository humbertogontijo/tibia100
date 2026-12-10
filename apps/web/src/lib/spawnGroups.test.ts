import { describe, expect, test } from 'bun:test'
import type { SpawnsFile } from '../data/spawns'
import { groupLevel, spawnGroups } from './spawnGroups'

const file = (spawns: SpawnsFile['monsters']): SpawnsFile => ({ source: '', cell: 16, monsters: spawns, bosses: {} })

describe('spawnGroups', () => {
  test('joins touching squares (diagonals too) and sums their monsters, ties by name', () => {
    const groups = spawnGroups(
      file({
        rat: [[0, 0, 7, 3], [16, 16, 7, 1]],
        wolf: [[16, 16, 7, 4], [64, 0, 7, 2]],
        bear: [[0, 0, 8, 9]],
      }),
      7,
      () => 1,
    )
    expect(groups.map((g) => [g.id, g.spawns, g.list])).toEqual([
      ['0,0', 8, [['rat', 4], ['wolf', 4]]],
      ['64,0', 2, [['wolf', 2]]],
    ])
    // The centre of its spawns: 3 at (8, 8), 5 at (24, 24).
    expect(groups[0]).toMatchObject({ x0: 0, y0: 0, x1: 32, y1: 32, at: [18, 18] })
  })

  test('a group sits in the middle of the groups it splits into', () => {
    // An L of squares, busiest at one end: the marker goes to the spawns' centre, not that end.
    const spawns = file({ rat: [[0, 0, 7, 6], [32, 0, 7, 1], [64, 0, 7, 1], [64, 32, 7, 1], [64, 64, 7, 1]] })
    const [out] = spawnGroups(spawns, 7, () => 0, groupLevel(0.5))
    const parts = spawnGroups(spawns, 7, () => 0, groupLevel(4))
    expect(parts.length).toBe(5)
    const mean = (i: 0 | 1) => Math.round(parts.reduce((s, g) => s + g.at[i] * g.spawns, 0) / out!.spawns)
    expect(out!.at).toEqual([mean(0), mean(1)])
    expect(out!.at).toEqual([30, 18])
  })

  test('keeps subareas apart', () => {
    const groups = spawnGroups(file({ rat: [[0, 0, 7, 1], [16, 0, 7, 1]] }), 7, (x) => (x < 16 ? 1 : 2))
    expect(groups.map((g) => g.sub)).toEqual([1, 2])
  })

  test('uses per-square subarea when present instead of surface lookup', () => {
    const groups = spawnGroups(file({ stag: [[0, 0, 5, 1, 521], [16, 0, 5, 1, 522]] }), 5, () => 522)
    expect(groups.map((g) => g.sub)).toEqual([521, 522])
  })

  test('splits a long run at the span', () => {
    const run = Array.from({ length: 10 }, (_, i) => [i * 16, 0, 7, 1] as [number, number, number, number])
    const groups = spawnGroups(file({ rat: run }), 7, () => 0, { span: 96, reach: 1 })
    expect(groups.length).toBe(2)
    expect(groups.every((g) => g.x1 - g.x0 <= 96)).toBe(true)
  })

  test('ungroups as the map zooms in', () => {
    // Two squares with a one-square gap: apart when zoomed in, one spot when zoomed out.
    const spawns = file({ rat: [[0, 0, 7, 1], [32, 0, 7, 1]] })
    const at = (scale: number) => spawnGroups(spawns, 7, () => 0, groupLevel(scale)).length
    expect(at(4)).toBe(2)
    expect(at(2)).toBe(2)
    expect(at(1)).toBe(1)
    expect(at(0.5)).toBe(1)
    // Zoomed all the way in, touching squares stay apart too.
    expect(spawnGroups(file({ rat: [[0, 0, 7, 1], [16, 0, 7, 1]] }), 7, () => 0, groupLevel(4)).length).toBe(2)
  })
})
