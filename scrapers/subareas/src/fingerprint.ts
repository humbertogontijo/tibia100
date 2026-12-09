/**
 * Placing a subarea by who lives there: a pocket whose spawns are mostly creatures TibiaWiki lists
 * for the subarea, inside the subarea's area, is likely part of it.
 *
 * Creatures that live in many subareas (rats, bugs) say little, so each creature weighs by how few
 * subarea lists name it (inverse document frequency).
 */

export type Spawn = { name: string; i: number }
export type Box = [number, number, number, number]
export type Candidate = { sub: number; creatures: string[]; box: Box }
export type Match = { sub: number; pocket: number; i: number; share: number; spawns: number }

export type FingerprintOptions = {
  /** Least weighted share of a pocket's spawns that must be on the subarea's list. */
  minShare: number
  /** Least spawns of listed creatures a pocket needs. */
  minSpawns: number
  /** Most pockets one subarea may take. */
  maxPockets: number
}

export const FINGERPRINT: FingerprintOptions = { minShare: 0.6, minSpawns: 3, maxPockets: 4 }

const key = (s: string) => s.toLowerCase()

/**
 * The pockets each candidate subarea most likely holds. `pocketOf` is each tile's pocket (0 none),
 * `xy` turns a tile index into its x, y. Pockets are scored by the weighted share of their spawns
 * on the subarea's list; a pocket goes to at most one subarea (the best share).
 */
export function fingerprint(
  candidates: Candidate[],
  lists: string[][],
  spawns: Spawn[],
  pocketOf: Int32Array,
  xy: (i: number) => [number, number],
  o: FingerprintOptions = FINGERPRINT,
): Match[] {
  // Inverse document frequency over every subarea list we know (not just the candidates').
  const df = new Map<string, number>()
  for (const l of lists) for (const c of new Set(l.map(key))) df.set(c, (df.get(c) ?? 0) + 1)
  const idf = (c: string) => Math.log((lists.length + 1) / ((df.get(c) ?? 0) + 1))

  const inPocket = new Map<number, Spawn[]>()
  for (const s of spawns) {
    const p = pocketOf[s.i]!
    if (p) (inPocket.get(p) ?? inPocket.set(p, []).get(p)!).push(s)
  }

  const best = new Map<number, Match>()
  for (const cand of candidates) {
    const listed = new Set(cand.creatures.map(key))
    if (!listed.size) continue
    const [x0, y0, x1, y1] = cand.box
    const found: Match[] = []
    for (const [pocket, ss] of inPocket) {
      const [x, y] = xy(ss[0]!.i)
      if (x < x0 || x > x1 || y < y0 || y > y1) continue
      let on = 0
      let all = 0
      let n = 0
      for (const s of ss) {
        const w = idf(key(s.name))
        all += w
        if (listed.has(key(s.name))) (on += w), n++
      }
      if (n < o.minSpawns || !all || on / all < o.minShare) continue
      found.push({ sub: cand.sub, pocket, i: ss.find((s) => listed.has(key(s.name)))!.i, share: on / all, spawns: n })
    }
    found.sort((a, b) => b.share * Math.log(1 + b.spawns) - a.share * Math.log(1 + a.spawns))
    for (const m of found.slice(0, o.maxPockets)) {
      const held = best.get(m.pocket)
      if (!held || m.share > held.share) best.set(m.pocket, m)
    }
  }
  return [...best.values()]
}

type MaskedSub = { area: number; origin: [number, number, number] | null; runs: [number, number, number][] }

/** Each area's extent: the boxes of its masked subareas and its label, grown by `margin`. */
export function areaBoxes(subs: MaskedSub[], areas: { id: number; label: number[] | null }[], margin: number): Map<number, Box> {
  const out = new Map<number, Box>()
  const add = (area: number, x0: number, y0: number, x1: number, y1: number) => {
    const b = out.get(area)
    out.set(area, b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1])
  }
  for (const s of subs) {
    if (!s.origin) continue
    const [ox, oy] = s.origin
    let x1 = ox
    let y1 = oy
    for (const [row, col, len] of s.runs) (x1 = Math.max(x1, ox + col + len)), (y1 = Math.max(y1, oy + row))
    add(s.area, ox, oy, x1, y1)
  }
  for (const a of areas) if (a.label) add(a.id, a.label[0]!, a.label[1]!, a.label[0]!, a.label[1]!)
  for (const [k, b] of out) out.set(k, [b[0] - margin, b[1] - margin, b[2] + margin, b[3] + margin])
  return out
}
