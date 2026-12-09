/**
 * A character's bestiary on the map: how far each creature is, and the charm points each subarea
 * still holds for them (its creatures in `areas.json`, very rare ones left out: you can't plan a
 * trip around them).
 */
import { STEP_MAX, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import type { AreasFile } from '../data/areas'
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
    const started = new Set(c.bestiary)
    p = {
      character: c,
      of: (key) => {
        if (catalog.index.bestiary.has(key)) {
          const kills = c.kills?.bestiary?.[key]
          if (bestiaryDone(c, key)) return { status: 'done', step: STEP_MAX.bestiary, max: STEP_MAX.bestiary, kills }
          if (started.has(key)) return { status: 'started', step: c.steps?.bestiary?.[key] ?? 0, max: STEP_MAX.bestiary, kills }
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

/** What a subarea still holds for the character: charm points, and rough hours for one trip finishing them. */
export type SubareaHunt = { gain: number; hours: number }

/**
 * Per subarea with something left (its surface spawns): the charm points its unfinished creatures
 * give, very rare ones aside, and the hours one trip there takes to finish them (the same estimate
 * as the planner's hunting areas: one travel, then each creature's hunt).
 */
export function subareaHunts(areas: AreasFile, p: MapProgress): Map<number, SubareaHunt> {
  const out = new Map<number, SubareaHunt>()
  for (const s of areas.subareas) {
    let gain = 0
    let hunt = 0
    for (const [key] of s.creatures) {
      const item = p.plan.get(key)
      if (!item || item.veryRare) continue
      gain += item.gain
      hunt += Math.max(0, (item.hours ?? 0) - TRAVEL_HOURS)
    }
    if (gain) out.set(s.id, { gain, hours: TRAVEL_HOURS + hunt })
  }
  return out
}
