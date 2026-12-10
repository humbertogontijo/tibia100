/**
 * Spawn squares grouped into spots for the map's monster markers, by zoom: zoomed out, squares up
 * to `reach` squares apart join while the group stays within `span` tiles; zoomed in, each 16-tile
 * square is its own spot. Groups never cross subareas. `groupLevel` picks the level for a scale.
 */
import { gridOf, subareaAt, type AreasFile } from '../data/areas'
import type { SpawnsFile } from '../data/spawns'

export type SpawnGroup = {
  /** Stable for the floor: its first square's corner. */
  id: string
  /** The subarea it lies in (0: none). */
  sub: number
  /** Its squares' bounds, in tiles (x1, y1 exclusive). */
  x0: number
  y0: number
  x1: number
  y1: number
  /** Where the marker goes: the centre of its spawns (each square's centre, weighted by its spawns),
   * to the tile. So a group sits in the middle of the smaller groups it splits into when zooming in. */
  at: [number, number]
  /** Spawns in all, and per monster, most first. */
  spawns: number
  list: [string, number][]
}

export type GroupLevel = {
  /** Widest a group may grow, in tiles. */
  span: number
  /** How many squares apart two squares may be and still join. */
  reach: number
}

/** Coarse to fine: each is used down to its scale (screen pixels per tile). */
const LEVELS: (GroupLevel & { from: number })[] = [
  { from: 3, span: 16, reach: 1 },
  { from: 1.5, span: 48, reach: 1 },
  { from: 0.75, span: 96, reach: 2 },
  { from: 0, span: 192, reach: 3 },
]

/** The grouping for a zoom: markers about 48 px apart or more. */
export function groupLevel(scale: number): GroupLevel {
  const { span, reach } = LEVELS.find((l) => scale >= l.from)!
  return { span, reach }
}

export function spawnGroups(
  spawns: SpawnsFile,
  z: number,
  subAt: (x: number, y: number) => number,
  { span, reach }: GroupLevel = { span: 96, reach: 1 },
): SpawnGroup[] {
  const cell = spawns.cell
  type Sq = { x: number; y: number; sub: number; n: number; by: Map<string, number> }
  const squares = new Map<string, Sq>()
  for (const [key, list] of Object.entries(spawns.monsters))
    for (const [x, y, sz, n, sub] of list) {
      if (sz !== z) continue
      const k = `${x},${y}`
      let sq = squares.get(k)
      if (!sq) squares.set(k, (sq = { x, y, sub: sub ?? subAt(x + cell / 2, y + cell / 2), n: 0, by: new Map() }))
      sq.n += n
      sq.by.set(key, (sq.by.get(key) ?? 0) + n)
    }

  // Squares in reading order, so groups (and their ids) come out the same every time.
  const order = [...squares.values()].sort((a, b) => a.y - b.y || a.x - b.x)
  const taken = new Set<Sq>()
  const out: SpawnGroup[] = []
  for (const seed of order) {
    if (taken.has(seed)) continue
    taken.add(seed)
    const members = [seed]
    let [x0, y0, x1, y1] = [seed.x, seed.y, seed.x + cell, seed.y + cell]
    for (let i = 0; i < members.length; i++) {
      const m = members[i]!
      for (let dy = -reach * cell; dy <= reach * cell; dy += cell)
        for (let dx = -reach * cell; dx <= reach * cell; dx += cell) {
          const next = squares.get(`${m.x + dx},${m.y + dy}`)
          if (!next || taken.has(next) || next.sub !== seed.sub) continue
          const [nx0, ny0] = [Math.min(x0, next.x), Math.min(y0, next.y)]
          const [nx1, ny1] = [Math.max(x1, next.x + cell), Math.max(y1, next.y + cell)]
          if (nx1 - nx0 > span || ny1 - ny0 > span) continue
          ;[x0, y0, x1, y1] = [nx0, ny0, nx1, ny1]
          taken.add(next)
          members.push(next)
        }
    }
    const by = new Map<string, number>()
    let [sx, sy, sn] = [0, 0, 0]
    for (const m of members) {
      sx += (m.x + cell / 2) * m.n
      sy += (m.y + cell / 2) * m.n
      sn += m.n
      for (const [k, n] of m.by) by.set(k, (by.get(k) ?? 0) + n)
    }
    const list = [...by].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
    out.push({
      id: `${seed.x},${seed.y}`,
      sub: seed.sub,
      x0,
      y0,
      x1,
      y1,
      at: [Math.round(sx / sn), Math.round(sy / sn)],
      spawns: list.reduce((s, [, n]) => s + n, 0),
      list,
    })
  }
  return out
}

const groupsByFloor = new WeakMap<SpawnsFile, Map<string, SpawnGroup[]>>()
/** Floor `z`'s spawn groups at a zoom level (cached per spawns file), each in the subarea its
 * squares are in; of `only` that monster's spawns when given. */
export function floorGroups(spawns: SpawnsFile, areas: AreasFile, z: number, level: GroupLevel, only: string): SpawnGroup[] {
  let floors = groupsByFloor.get(spawns)
  if (!floors) groupsByFloor.set(spawns, (floors = new Map()))
  const k = `${z}:${level.span}:${level.reach}:${only}`
  let groups = floors.get(k)
  if (!groups) {
    const grid = gridOf(areas)
    const from = only ? { ...spawns, monsters: { [only]: spawns.monsters[only] ?? [] } } : spawns
    floors.set(k, (groups = spawnGroups(from, z, (x, y) => subareaAt(grid, x, y), level)))
  }
  return groups
}
