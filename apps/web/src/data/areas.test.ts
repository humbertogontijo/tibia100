import { describe, expect, test } from 'bun:test'
import { creaturesIn, forEachBorderTile, labelOf, subareaAt, subareaGrid, type MapSubarea } from './areas'

const sub = (id: number, origin: [number, number, number] | null, runs: number[], label: MapSubarea['label'] = null): MapSubarea => ({
  id,
  name: `s${id}`,
  area: 1,
  label,
  origin,
  runs,
  creatures: [],
})

describe('areas', () => {
  // s1: a 3×3 square at (100, 200); s2: one row of 2 tiles right of it.
  const subs = [sub(1, [100, 200, 7], [0, 0, 3, 1, 0, 3, 2, 0, 3]), sub(2, [103, 201, 7], [0, 0, 2]), sub(3, null, [])]
  const g = subareaGrid(subs)

  test('finds the subarea of a tile', () => {
    expect(subareaAt(g, 100, 200)).toBe(1)
    expect(subareaAt(g, 102, 202)).toBe(1)
    expect(subareaAt(g, 104, 201)).toBe(2)
    expect(subareaAt(g, 103, 200)).toBe(0)
    expect(subareaAt(g, 99, 200)).toBe(0)
    expect(subareaAt(g, 500, 500)).toBe(0)
  })

  test('border tiles skip the inside', () => {
    const tiles: string[] = []
    forEachBorderTile(g, 1, (x, y) => tiles.push(`${x},${y}`), subs)
    expect(tiles).toHaveLength(8)
    expect(tiles).not.toContain('101,201')
    let all = 0
    forEachBorderTile(g, null, () => all++)
    expect(all).toBe(10)
  })

  test('a label falls back to the middle row', () => {
    expect(labelOf(sub(4, [10, 20, 7], [0, 0, 1], [1, 2, 7]))).toEqual([1, 2, 7])
    expect(labelOf(subs[0]!)).toEqual([101, 201, 7])
    expect(labelOf(subs[2]!)).toBeNull()
  })

  test('creatures in a box', () => {
    const spawns = {
      source: '',
      cell: 16,
      spawns: {
        rat: [
          [96, 192, 8, 2],
          [400, 400, 8, 5],
        ] as [number, number, number, number][],
        bat: [[112, 192, 8, 3]] as [number, number, number, number][],
        cat: [[96, 192, 7, 1]] as [number, number, number, number][],
      },
    }
    expect(creaturesIn(spawns, 8, 100, 200, 120, 210)).toEqual([
      ['bat', 3],
      ['rat', 2],
    ])
  })
})
