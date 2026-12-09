import { expect, test } from 'bun:test'
import { CHANGE, DEFAULTS, WALK, WALL, crop, fillIslands, grow, indexOf, snap, votePockets, type World } from './grow'

/** Floors drawn as rows of text: `.` walk, `#` wall, `S` floor change. */
function world(...floors: string[][]): World {
  const h = floors[0]!.length
  const w = floors[0]![0]!.length
  const tiles = new Uint8Array(w * h * floors.length)
  floors.forEach((rows, z) =>
    rows.forEach((row, y) =>
      [...row].forEach((c, x) => (tiles[z * w * h + y * w + x] = c === '#' ? WALL : c === 'S' ? CHANGE : WALK)),
    ),
  )
  return { x0: 100, y0: 200, w, h, floors: floors.length, tiles }
}

test('splits a corridor halfway between two seeds', () => {
  const wd = world(['..........'])
  const { label } = grow(wd, [
    { sub: 1, i: indexOf(wd, 100, 200, 0) },
    { sub: 2, i: indexOf(wd, 109, 200, 0) },
  ])
  expect([...label]).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2])
})

test('walls block, and floors connect only through facing floor changes', () => {
  // Floor 0: seed 1 on the left, a wall, then seed 2's side with a staircase down at x 105.
  // Floor 1: a cave under the staircase (its own at x 104), and a closed room at x 100 under seed 1
  // whose ladder faces nothing on floor 0.
  const wd = world(['..#..S', '..#...'], ['S#..S.', '##...#'])
  const { label } = grow(wd, [
    { sub: 1, i: indexOf(wd, 100, 200, 0) },
    { sub: 2, i: indexOf(wd, 104, 200, 0) },
  ])
  const at = (x: number, y: number, z: number) => label[indexOf(wd, x, y, z)]
  expect(at(101, 201, 0)).toBe(1)
  expect(at(102, 200, 0)).toBe(0)
  expect(at(104, 201, 1)).toBe(2)
  expect(at(100, 200, 1)).toBe(0)
})

test('fixed tiles keep their subarea and are not walked through', () => {
  const wd = world(['......'])
  const fixed = new Uint16Array(6)
  fixed[2] = 7
  const { label } = grow(wd, [{ sub: 1, i: 0 }], { ...DEFAULTS, fixed })
  expect([...label]).toEqual([1, 1, 7, 7, 7, 7])
})

test('snap finds the nearest walkable tile; crop keeps coordinates', () => {
  const wd = world(['###.', '####'])
  expect(snap(wd, 100, 201, 0, 1)).toBe(-1)
  expect(snap(wd, 101, 201, 0, 2)).toBe(indexOf(wd, 103, 200, 0))
  const c = crop(wd, 102, 200, 150, 201)
  expect(c.w).toBe(2)
  expect(c.tiles[indexOf(c, 103, 200, 0)]).toBe(WALK)
})

test('islands join the nearest labelled tile on their floor', () => {
  const wd = world(['..#..##.'])
  const { label } = grow(wd, [{ sub: 1, i: 0 }, { sub: 2, i: 4 }])
  expect([...label]).toEqual([1, 1, 0, 2, 2, 0, 0, 0])
  expect(fillIslands(wd, label)).toBe(1)
  expect([...label]).toEqual([1, 1, 0, 2, 2, 0, 0, 2])
})

test('a head start makes weaker seeds claim only what is clearly theirs', () => {
  const wd = world(['..........'])
  const { label } = grow(wd, [
    { sub: 1, i: 0 },
    { sub: 2, i: 9, head: 8 },
  ])
  expect([...label]).toEqual([1, 1, 1, 1, 1, 1, 1, 2, 2, 2])
})

test('a pocket goes wholly to its majority, unless two subareas start in it', () => {
  const wd = world(['.....#..'])
  const label = new Uint16Array([1, 1, 1, 2, 2, 0, 2, 3])
  expect(votePockets(wd, label, [])).toBe(3)
  expect([...label]).toEqual([1, 1, 1, 1, 1, 0, 2, 2])
  const kept = new Uint16Array([1, 1, 1, 2, 2, 0, 2, 3])
  votePockets(wd, kept, [{ sub: 1, i: 0 }, { sub: 2, i: 4 }])
  expect([...kept].slice(0, 5)).toEqual([1, 1, 1, 2, 2])
})

test('teleports carry a walk one way', () => {
  const wd = world(['..#..'])
  const jumps = new Map([[1, [4]]])
  const { label } = grow(wd, [{ sub: 1, i: 0 }, { sub: 2, i: 3, head: 50 }], { ...DEFAULTS, jumps })
  expect([...label]).toEqual([1, 1, 0, 1, 1])
})
