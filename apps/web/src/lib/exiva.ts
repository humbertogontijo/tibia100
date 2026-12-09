/**
 * Exiva results (Find Person, Find Fiend) read into where the target can be, and several of them
 * intersected. The rules, from TibiaMaps' research (tibiamaps.io/blog/exiva, which TibiaWiki's Find
 * Person article follows):
 *
 * - Distance is square, not round: the larger of |dx| and |dy|. 0–4 "standing next to you",
 *   5–99 "to the …", 100–250 "far to the …", 251+ "very far to the …".
 * - On another floor: 0–4 "above / below you", 5–99 "on a higher / lower level to the …"; beyond
 *   that the floor isn't told.
 * - Direction: the 8 winds split on the half-winds, lines of slope 2.42 : 1 (north when
 *   |dy| > 2.42·|dx|, and so on). Squares right on a line can round either way, so a square counts
 *   for a direction when any point within it does.
 *
 * Find Fiend also names the creature's bestiary difficulty ('… difficulty level "Medium"';
 * "unknown" when its bestiary isn't complete).
 */

export type Dir = 'north' | 'north-east' | 'east' | 'south-east' | 'south' | 'south-west' | 'west' | 'north-west'
export type Range = 'next' | 'near' | 'far' | 'veryFar'
/** 0 same floor (or not told), -1 above you (a higher level, smaller z), 1 below you. */
export type Level = 'same' | 'higher' | 'lower' | 'any'

export type Exiva = {
  range: Range
  /** Null when standing next to you. */
  dir: Dir | null
  level: Level
  /** Find Fiend's difficulty, lowercase ("medium", "unknown"); undefined for Find Person. */
  difficulty?: string
}

const DIRS: Dir[] = ['north-east', 'north-west', 'south-east', 'south-west', 'north', 'south', 'east', 'west']
const RATIO = 2.42

/** Reads one exiva result line (a timestamp or a speaker in front is fine). Null if it isn't one. */
export function parseExiva(text: string): Exiva | null {
  const s = text.replace(/[“”„]/g, '"').replace(/\s+/g, ' ').toLowerCase()
  const diff = s.match(/difficulty level "([a-z ]+)"/)?.[1]?.trim()
  const withDiff = (e: Exiva): Exiva => (diff ? { ...e, difficulty: diff } : e)
  if (/standing next to you/.test(s)) return withDiff({ range: 'next', dir: null, level: 'same' })
  const near = s.match(/\bis (above|below) you\b/)
  if (near) return withDiff({ range: 'next', dir: null, level: near[1] === 'above' ? 'higher' : 'lower' })
  const dirOf = (from: number) => DIRS.find((d) => s.startsWith(d, from)) ?? null
  const lvl = s.match(/on a (higher|lower) level to the /)
  if (lvl) {
    const dir = dirOf(lvl.index! + lvl[0].length)
    return dir ? withDiff({ range: 'near', dir, level: lvl[1] as 'higher' | 'lower' }) : null
  }
  const m = s.match(/\b(very far|far)? ?to the /)
  if (!m) return null
  const dir = dirOf(m.index! + m[0].length)
  if (!dir) return null
  const range: Range = m[1] === 'very far' ? 'veryFar' : m[1] === 'far' ? 'far' : 'near'
  // Near and on the same floor; far away the floor isn't told.
  return withDiff({ range, dir, level: range === 'near' ? 'same' : 'any' })
}

/** Each range's distances, inclusive. */
const RANGE_SPAN: Record<Range, [number, number]> = { next: [0, 4], near: [5, 99], far: [100, 250], veryFar: [251, Infinity] }

/** The range a square offset falls in. */
export function rangeOf(dx: number, dy: number): Range {
  const d = Math.max(Math.abs(dx), Math.abs(dy))
  return d <= 4 ? 'next' : d <= 99 ? 'near' : d <= 250 ? 'far' : 'veryFar'
}

/** The direction of an exact offset (y grows southward), or null at the origin. */
function exactDir(dx: number, dy: number): Dir | null {
  if (dx === 0 && dy === 0) return null
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ay > RATIO * ax) return dy < 0 ? 'north' : 'south'
  if (ax > RATIO * ay) return dx > 0 ? 'east' : 'west'
  return `${dy < 0 ? 'north' : 'south'}-${dx > 0 ? 'east' : 'west'}` as Dir
}

/** Whether the square at offset (dx, dy) can give `dir`: any point of it lies in that sector. */
export function dirFits(dx: number, dy: number, dir: Dir): boolean {
  for (const [ox, oy] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const)
    if (exactDir(dx + ox, dy + oy) === dir) return true
  return false
}

/** Whether a target at (x, y, z) fits an exiva cast from (px, py, pz). */
export function fits(e: Exiva, from: [number, number, number], at: [number, number, number]): boolean {
  const dx = at[0] - from[0]
  const dy = at[1] - from[1]
  const dz = at[2] - from[2]
  if (rangeOf(dx, dy) !== e.range) return false
  if (e.level === 'same' && dz !== 0) return false
  // A higher level is a smaller z (floor 7 is the ground, 0 the sky).
  if (e.level === 'higher' && dz >= 0) return false
  if (e.level === 'lower' && dz <= 0) return false
  return e.dir == null || dirFits(dx, dy, e.dir)
}

export type Cast = { exiva: Exiva; from: [number, number, number] }

/** Whether a target position fits every cast. */
export function fitsAll(casts: Cast[], at: [number, number, number]): boolean {
  return casts.every((c) => fits(c.exiva, c.from, at))
}

/**
 * Whether any tile of the `cell` × `cell` square at (x, y) on floor `z` fits every cast (spawn
 * squares are given by their top-left tile). Used to pick the spawns a result points to.
 */
export function cellMayFit(casts: Cast[], x: number, y: number, z: number, cell: number): boolean {
  // Cheap first: the square's nearest and farthest distance must reach each cast's range.
  for (const c of casts) {
    const span = (a: number, b: number) => (a <= 0 && b >= 0 ? 0 : Math.min(Math.abs(a), Math.abs(b)))
    const dx0 = x - c.from[0]
    const dy0 = y - c.from[1]
    const dx1 = dx0 + cell - 1
    const dy1 = dy0 + cell - 1
    const near = Math.max(span(dx0, dx1), span(dy0, dy1))
    const far = Math.max(Math.abs(dx0), Math.abs(dx1), Math.abs(dy0), Math.abs(dy1))
    const [lo, hi] = RANGE_SPAN[c.exiva.range]
    if (far < lo || near > hi) return false
  }
  for (let oy = 0; oy < cell; oy++) for (let ox = 0; ox < cell; ox++) if (fitsAll(casts, [x + ox, y + oy, z])) return true
  return false
}
