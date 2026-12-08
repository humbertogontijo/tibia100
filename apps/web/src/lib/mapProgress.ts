/**
 * A character's bestiary on the map: how far each creature is, the charm points each subarea still
 * holds for them, and the hunting spots worth a trip, ranked the way the planner ranks hunts
 * (charm points per hour, one trip per spot; see `planner.ts`).
 *
 * A spot is a subarea on one floor. Subareas have shapes on the surface only, so an underground
 * spawn counts for the subarea above it ("Edron Orc Fortress, floor 9"). Very rare creatures are
 * left out of the ranking: you can't plan a trip around them.
 */
import { STEP_MAX, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { subareaAt, type AreasFile, type SubareaGrid } from '../data/areas'
import type { SpawnsFile } from '../data/spawns'
import { bestiaryPlan, TRAVEL_HOURS, type PlanItem } from './planner'
import { bestiaryDone, bossStep } from './progress'

/** Where a character is with a creature: finished, started (at `step` of `max`), or not started. */
export type CreatureState = { status: 'done' | 'started' | 'none'; step: number; max: number; kills?: number }

export type MapProgress = {
  character: Character
  /** Bestiary and bosstiary keys the character has; the rest are not started. */
  of: (key: string) => CreatureState
  /** What finishing each unfinished bestiary creature gives and takes. */
  plan: Map<string, PlanItem>
}

const cache = new WeakMap<Character, WeakMap<Catalog, MapProgress>>()

/** The character's progress, built once per character record and catalog. */
export function mapProgress(catalog: Catalog, c: Character): MapProgress {
  let byCatalog = cache.get(c)
  if (!byCatalog) cache.set(c, (byCatalog = new WeakMap()))
  let p = byCatalog.get(catalog)
  if (!p) {
    const NONE: CreatureState = { status: 'none', step: 0, max: STEP_MAX.bestiary }
    p = {
      character: c,
      of: (key) => {
        if (catalog.index.bestiary.has(key)) {
          const kills = c.kills?.bestiary?.[key]
          if (bestiaryDone(c, key)) return { status: 'done', step: STEP_MAX.bestiary, max: STEP_MAX.bestiary, kills }
          if (c.bestiary.includes(key)) return { status: 'started', step: c.steps?.bestiary?.[key] ?? 0, max: STEP_MAX.bestiary, kills }
          return NONE
        }
        const step = bossStep(c, key)
        const max = STEP_MAX.bosstiary
        const kills = c.kills?.bosstiary?.[key]
        if (step == null) return { status: 'none', step: 0, max }
        return { status: step >= max ? 'done' : 'started', step, max, kills }
      },
      plan: new Map(bestiaryPlan(catalog, c).map((i) => [i.key, i])),
    }
    byCatalog.set(catalog, p)
  }
  return p
}

/** Charm points left in each subarea (its surface spawns): the unfinished creatures, very rare ones aside. */
export function subareaPoints(areas: AreasFile, p: MapProgress): Map<number, number> {
  const out = new Map<number, number>()
  for (const s of areas.subareas) {
    let n = 0
    for (const [key] of s.creatures) {
      const item = p.plan.get(key)
      if (item && !item.veryRare) n += item.gain
    }
    if (n) out.set(s.id, n)
  }
  return out
}

export type SpotCreature = { key: string; item: PlanItem; spawns: number }
export type HuntingSpot = {
  /** Subarea id (0 when the spawns lie outside every subarea), and the floor. */
  sub: number
  z: number
  creatures: SpotCreature[]
  /** Charm points for finishing them, and rough hours for one trip doing it. */
  gain: number
  hours: number
  /** The spawn square with the most of them (its top-left tile), to center on. */
  at: [number, number]
}

/** A creature counts at a spot from this many spawns (or all it has, when it has fewer anywhere):
 * a stray spawn doesn't make a place to hunt it. */
const MIN_SPAWNS = 3

/** Every spot with unfinished creatures, best charm points per hour first. */
export function huntingSpots(spawns: SpawnsFile, grid: SubareaGrid, p: MapProgress): HuntingSpot[] {
  const half = spawns.cell / 2
  type Acc = { sub: number; z: number; by: Map<string, number>; cells: Map<string, number> }
  const spots = new Map<string, Acc>()
  const total = new Map<string, number>()
  for (const [key, squares] of Object.entries(spawns.spawns)) {
    const item = p.plan.get(key)
    if (!item || item.veryRare) continue
    for (const [x, y, z, n] of squares) {
      total.set(key, (total.get(key) ?? 0) + n)
      const sub = subareaAt(grid, x + half, y + half)
      // Outside every subarea: group by a 128-tile square instead.
      const id = sub ? `${sub}:${z}` : `~${Math.floor(x / 128)},${Math.floor(y / 128)}:${z}`
      let acc = spots.get(id)
      if (!acc) spots.set(id, (acc = { sub, z, by: new Map(), cells: new Map() }))
      acc.by.set(key, (acc.by.get(key) ?? 0) + n)
      const c = `${x},${y}`
      acc.cells.set(c, (acc.cells.get(c) ?? 0) + n)
    }
  }
  const out: HuntingSpot[] = []
  for (const acc of spots.values()) {
    const creatures: SpotCreature[] = []
    for (const [key, n] of acc.by)
      if (n >= Math.min(MIN_SPAWNS, total.get(key)!)) creatures.push({ key, item: p.plan.get(key)!, spawns: n })
    if (!creatures.length) continue
    creatures.sort((a, b) => b.item.gain - a.item.gain || b.spawns - a.spawns)
    let best = ''
    let most = -1
    for (const [c, n] of acc.cells) if (n > most) [best, most] = [c, n]
    const [x, y] = best.split(',').map(Number) as [number, number]
    out.push({
      sub: acc.sub,
      z: acc.z,
      creatures,
      gain: creatures.reduce((n, c) => n + c.item.gain, 0),
      hours: TRAVEL_HOURS + creatures.reduce((n, c) => n + Math.max(0, (c.item.hours ?? 0) - TRAVEL_HOURS), 0),
      at: [x, y],
    })
  }
  return out.sort((a, b) => b.gain / b.hours - a.gain / a.hours || b.gain - a.gain)
}
