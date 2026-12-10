import { describe, expect, test } from 'bun:test'
import { anchorOf, boundsOf, inBox, labelOf, subareaAt, subareaGrid, type MapSubarea } from './areas'

const sub = (id: number, origin: [number, number, number] | null, runs: number[], label: MapSubarea['label'] = null): MapSubarea => ({
  id,
  name: `s${id}`,
  area: 1,
  label,
  origin,
  runs,
  monsters: [],
  size: null,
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

  test('a label falls back to the middle row', () => {
    expect(labelOf(sub(4, [10, 20, 7], [0, 0, 1], [1, 2, 7]))).toEqual([1, 2, 7])
    expect(labelOf(subs[0]!)).toEqual([101, 201, 7])
    expect(labelOf(subs[2]!)).toBeNull()
  })

  test('anchors a subarea at its label, else its first NPC', () => {
    const file = { areas: [], subareas: subs, npcs: [['Bob', 50, 60, 9, 3]] } as unknown as Parameters<typeof anchorOf>[0]
    expect(anchorOf(file, 1)).toEqual([101, 201, 7])
    expect(anchorOf(file, 3)).toEqual([50, 60, 9])
    expect(anchorOf(file, 99)).toBeNull()
    expect(inBox({ x0: 0, y0: 0, x1: 10, y1: 10 }, 9, 0)).toBe(true)
    expect(inBox({ x0: 0, y0: 0, x1: 10, y1: 10 }, 10, 0)).toBe(false)
  })

  test('a subarea spans the tiles of all its runs', () => {
    // Rows (dy, dx, len) from (100, 200): 2 tiles at dx 1, then 4 at dx 0, 2 rows down.
    expect(boundsOf(sub(5, [100, 200, 7], [0, 1, 2, 2, 0, 4]))).toEqual({ x0: 100, y0: 200, x1: 103, y1: 202 })
    expect(boundsOf(sub(6, null, []))).toBeNull()
  })
})
