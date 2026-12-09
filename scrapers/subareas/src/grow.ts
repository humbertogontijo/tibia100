/**
 * Grows subareas over a walkable world, nearest seed first: every tile goes to the seed it is the
 * shortest walk from. A walk steps to the 8 neighbours on a floor, and between floors only through
 * floor-change tiles (stairs, ladders, holes, rope spots) that face each other on adjacent floors.
 *
 * The world is a window of the map (`x0`, `y0`, `w` × `h`, every floor), so a run can cover a
 * neighbourhood instead of the whole map. Tile index: `z * w * h + y * w + x` (window-local).
 */

export const WALL = 0
export const WALK = 1
/** A floor change: walkable, and linked to the floor changes facing it one floor up and down. */
export const CHANGE = 2

export type World = {
  x0: number
  y0: number
  w: number
  h: number
  floors: number
  /** One of WALL / WALK / CHANGE per tile. */
  tiles: Uint8Array
}

export type Seed = { sub: number; x: number; y: number; z: number }

export type GrowOptions = {
  /** Cost of a straight step. */
  step: number
  /** Cost of a diagonal step. */
  diagonal: number
  /** Cost of changing floor. */
  floorCost: number
  /** How far apart (Chebyshev) two floor changes on adjacent floors may be and still connect. */
  linkReach: number
  /** A floor change leads to `change`: only floor changes facing it; `walk`: any walkable tile. */
  linkTo?: 'change' | 'walk'
  /** Per subarea, a floor change's cost instead of `floorCost` (index = subarea id). */
  floorCostOf?: Uint32Array
  /** Cost of a one-way link (`jumps`); `floorCost` when absent. */
  jumpCost?: number
  /** One-way links (teleports): from a tile to tiles. */
  jumps?: Map<number, number[]>
  /** Tiles already decided (0 = open): kept as they are, and they seed their own subarea. */
  fixed?: Uint16Array
}

export const DEFAULTS: GrowOptions = { step: 2, diagonal: 3, floorCost: 10, linkReach: 2 }

export type Growth = { label: Uint16Array; dist: Uint32Array }

const UNSEEN = 0xffffffff

export function indexOf(world: World, x: number, y: number, z: number): number {
  const lx = x - world.x0
  const ly = y - world.y0
  if (lx < 0 || ly < 0 || lx >= world.w || ly >= world.h || z < 0 || z >= world.floors) return -1
  return z * world.w * world.h + ly * world.w + lx
}

/** The walkable tile nearest (Chebyshev rings) to a point on its floor, within `radius`; -1 if none. */
export function snap(world: World, x: number, y: number, z: number, radius: number): number {
  for (let r = 0; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const i = indexOf(world, x + dx, y + dy, z)
        if (i >= 0 && world.tiles[i] !== WALL) return i
      }
    }
  }
  return -1
}

/**
 * Nearest-seed growth (Dijkstra over small integer costs, bucket queue). Seeds that don't land on a
 * walkable tile are dropped. Ties go to whichever seed reached the tile first (seed order).
 */
/** A start: tile `i` for subarea `sub`, `head` (default 0) the walk it starts behind, so weaker
 *  evidence only claims tiles clearly nearer to it than to anything else. */
export type Start = { sub: number; i: number; head?: number }

export function grow(world: World, seeds: Start[], o: GrowOptions = DEFAULTS): Growth {
  const { w, h, floors, tiles } = world
  const plane = w * h
  const label = new Uint16Array(tiles.length)
  const dist = new Uint32Array(tiles.length).fill(UNSEEN)
  // Bucket queue over a ring: costs are small integers, so only the next `span` distances are live.
  let maxCost = Math.max(o.step, o.diagonal, o.floorCost, o.jumpCost ?? 0)
  if (o.floorCostOf) for (const c of o.floorCostOf) maxCost = Math.max(maxCost, c)
  const span = seeds.reduce((m, s) => Math.max(m, s.head ?? 0), maxCost) + 1
  const jumpCost = o.jumpCost ?? o.floorCost
  const ring = Array.from({ length: span }, () => new Int32Array(1024))
  const fill = new Int32Array(span)
  let pending = 0
  const push = (i: number, d: number, sub: number) => {
    if (d >= dist[i]!) return
    dist[i] = d
    label[i] = sub
    const b = d % span
    let arr = ring[b]!
    if (fill[b] === arr.length) {
      const next = new Int32Array(arr.length * 2)
      next.set(arr)
      ring[b] = arr = next
    }
    arr[fill[b]!++] = i
    pending++
  }
  if (o.fixed) for (let i = 0; i < tiles.length; i++) if (o.fixed[i] && tiles[i] !== WALL) push(i, 0, o.fixed[i]!)
  for (const s of seeds) if (s.i >= 0 && tiles[s.i] !== WALL) push(s.i, s.head ?? 0, s.sub)

  const r = o.linkReach
  const fixed = o.fixed
  const anyWalk = o.linkTo === 'walk'
  for (let d = 0; pending > 0; d++) {
    const b = d % span
    // Entries pushed at this distance while draining it land in the same bucket: keep popping.
    while (fill[b]! > 0) {
      const i = ring[b]![--fill[b]!]!
      pending--
      if (dist[i] !== d) continue
      const sub = label[i]!
      const z = (i / plane) | 0
      const rest = i - z * plane
      const y = (rest / w) | 0
      const x = rest - y * w
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const n = z * plane + ny * w + nx
          if (tiles[n] === WALL || (fixed && fixed[n])) continue
          push(n, d + (dx && dy ? o.diagonal : o.step), sub)
        }
      }
      const to = o.jumps?.get(i)
      if (to) for (const n of to) if (!(fixed && fixed[n])) push(n, d + jumpCost, sub)
      if (tiles[i] !== CHANGE) continue
      const floorCost = o.floorCostOf?.[sub] || o.floorCost
      for (let nz = z - 1; nz <= z + 1; nz += 2) {
        if (nz < 0 || nz >= floors) continue
        for (let dy = -r; dy <= r; dy++) {
          const ny = y + dy
          if (ny < 0 || ny >= h) continue
          for (let dx = -r; dx <= r; dx++) {
            const nx = x + dx
            if (nx < 0 || nx >= w) continue
            const n = nz * plane + ny * w + nx
            if ((anyWalk ? tiles[n] === WALL : tiles[n] !== CHANGE) || (fixed && fixed[n])) continue
            push(n, d + floorCost, sub)
          }
        }
      }
    }
  }
  return { label, dist }
}

/**
 * Walkable tiles no walk reached (behind teleports, boats, closed doors) join the labelled tile
 * nearest them on their own floor, as the crow flies (Chebyshev, through walls).
 */
export function fillIslands(world: World, label: Uint16Array): number {
  const { w, h, floors, tiles } = world
  const plane = w * h
  const queue = new Int32Array(plane)
  const near = new Uint16Array(plane)
  let filled = 0
  for (let z = 0; z < floors; z++) {
    const base = z * plane
    let head = 0
    let tail = 0
    near.fill(0)
    for (let i = 0; i < plane; i++) if (label[base + i]) (near[i] = label[base + i]!), (queue[tail++] = i)
    if (tail === 0) continue
    while (head < tail) {
      const i = queue[head++]!
      const y = (i / w) | 0
      const x = i - y * w
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const n = ny * w + nx
          if (near[n]) continue
          near[n] = near[i]!
          queue[tail++] = n
        }
      }
    }
    for (let i = 0; i < plane; i++) if (!label[base + i] && tiles[base + i] !== WALL) (label[base + i] = near[i]!), filled++
  }
  return filled
}

/** A cut-out of `world` (every floor) as its own world. */
export function crop(world: World, x0: number, y0: number, x1: number, y1: number): World {
  const ax = Math.max(x0, world.x0)
  const ay = Math.max(y0, world.y0)
  const bx = Math.min(x1, world.x0 + world.w - 1)
  const by = Math.min(y1, world.y0 + world.h - 1)
  const w = bx - ax + 1
  const h = by - ay + 1
  const tiles = new Uint8Array(w * h * world.floors)
  for (let z = 0; z < world.floors; z++) {
    for (let y = 0; y < h; y++) {
      const from = z * world.w * world.h + (y + ay - world.y0) * world.w + (ax - world.x0)
      tiles.set(world.tiles.subarray(from, from + w), z * w * h + y * w)
    }
  }
  return { x0: ax, y0: ay, w, h, floors: world.floors, tiles }
}

/**
 * Pockets: the walkable patches of a floor (8 neighbours), cut at floor changes, which belong to no
 * pocket. Returns each tile's pocket (0 = none) and the pocket count.
 */
export function pockets(world: World, floorsFrom = 0, floorsTo = world.floors - 1): { id: Int32Array; count: number } {
  const { w, h, tiles } = world
  const plane = w * h
  const id = new Int32Array(tiles.length)
  const queue = new Int32Array(plane)
  let count = 0
  for (let z = floorsFrom; z <= floorsTo; z++) {
    const base = z * plane
    for (let s = 0; s < plane; s++) {
      if (tiles[base + s] !== WALK || id[base + s]) continue
      id[base + s] = ++count
      let head = 0
      let tail = 0
      queue[tail++] = s
      while (head < tail) {
        const i = queue[head++]!
        const y = (i / w) | 0
        const x = i - y * w
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy
          if (ny < 0 || ny >= h) continue
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            if (nx < 0 || nx >= w) continue
            const n = ny * w + nx
            if (tiles[base + n] !== WALK || id[base + n]) continue
            id[base + n] = count
            queue[tail++] = n
          }
        }
      }
    }
  }
  return { id, count }
}

/**
 * Hands each pocket wholly to the subarea holding most of it, unless starts of two or more
 * subareas stand in it (then the growth's split stays). Floor changes take their neighbours' vote.
 * Returns how many tiles changed.
 */
export function votePockets(world: World, label: Uint16Array, starts: Start[], floorsFrom = 0, floorsTo = world.floors - 1): number {
  const { id, count } = pockets(world, floorsFrom, floorsTo)
  const mixed = new Uint8Array(count + 1)
  const owner = new Uint16Array(count + 1)
  for (const s of starts) {
    const p = s.i >= 0 ? id[s.i]! : 0
    if (!p || s.head) continue
    if (owner[p] && owner[p] !== s.sub) mixed[p] = 1
    owner[p] = s.sub
  }
  const votes = new Map<number, Map<number, number>>()
  for (let i = 0; i < label.length; i++) {
    const p = id[i]!
    if (!p || mixed[p] || !label[i]) continue
    let v = votes.get(p)
    if (!v) votes.set(p, (v = new Map()))
    v.set(label[i]!, (v.get(label[i]!) ?? 0) + 1)
  }
  const winner = new Uint16Array(count + 1)
  for (const [p, v] of votes) {
    let best = 0
    let n = -1
    for (const [sub, k] of v) if (k > n) (best = sub), (n = k)
    winner[p] = best
  }
  let changed = 0
  for (let i = 0; i < label.length; i++) {
    const p = id[i]!
    if (!p || !winner[p] || label[i] === winner[p]) continue
    label[i] = winner[p]!
    changed++
  }
  return changed
}
