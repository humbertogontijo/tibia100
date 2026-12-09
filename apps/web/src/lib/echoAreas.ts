/**
 * Echo Wardens by Cyclopedia subarea: what each subarea still holds for a character (Echo Warden
 * charm points of creatures living there whose Warden it hasn't defeated) and how big the subarea
 * is. Each subarea has one echo portal, so a small one is quicker to search.
 *
 * A subarea's creatures are `areas.json`'s list (the one the whole map uses): Crystal Server's
 * spawns inside it on any floor, then the ones only TibiaWiki's locations put there.
 *
 * Sizes are walkable tiles on every floor as `scrapers/subareas` estimates them: CipSoft draws only
 * the surface, so the rest is grown from the map's own points (or TibiaWiki's) and `basis` says how
 * far to trust it.
 */
import type { BestiaryEntry, Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import type { AreasFile, MapSubarea, SubareaBasis } from '../data/areas'
import { creatureEchoPoints } from '@tibia100/shared/completion'
import { bestiaryDone } from './progress'

export type EchoCreature = {
  entry: BestiaryEntry
  points: number
  /** Its Echo Warden is defeated. */
  have: boolean
  /** Bestiary complete: its Warden shows up more often. */
  ready: boolean
  /** Placed there by TibiaWiki only (no spawn inside the subarea). */
  wikiOnly: boolean
}

export type EchoArea = {
  sub: MapSubarea
  /** The area listing it (Thais, Edron, …). */
  area: string
  /** Walkable tiles on every floor (estimated); null when nothing places the subarea. */
  tiles: number | null
  /** What the size rests on; null with `tiles`. */
  basis: SubareaBasis | null
  /** Every creature there that can have an Echo Warden, most points first. */
  creatures: EchoCreature[]
  /** Echo Warden points still to get there, and how many creatures that is. */
  missingPoints: number
  missing: number
  /** Of those, the points of creatures whose bestiary is complete. */
  readyPoints: number
}

export function echoAreas(catalog: Catalog, areas: AreasFile, c: Character | null): EchoArea[] {
  const have = new Set(c?.echo ?? [])

  const areaName = new Map(areas.areas.map((a) => [a.id, a.name]))
  const out: EchoArea[] = []
  for (const s of areas.subareas) {
    const creatures: EchoCreature[] = []
    for (const [key, spawns] of s.creatures) {
      const entry = catalog.index.bestiary.get(key) as BestiaryEntry | undefined
      if (!entry) continue
      const points = creatureEchoPoints(entry)
      if (!points) continue
      creatures.push({ entry, points, have: have.has(key), ready: !!c && bestiaryDone(c, key), wikiOnly: spawns === 0 })
    }
    if (!creatures.length) continue
    creatures.sort((a, b) => Number(a.have) - Number(b.have) || b.points - a.points || a.entry.name.localeCompare(b.entry.name))
    const missing = creatures.filter((x) => !x.have)
    out.push({
      sub: s,
      area: areaName.get(s.area) ?? '',
      tiles: s.size?.tiles ?? null,
      basis: s.size?.basis ?? null,
      creatures,
      missingPoints: missing.reduce((n, x) => n + x.points, 0),
      missing: missing.length,
      readyPoints: missing.filter((x) => x.ready).reduce((n, x) => n + x.points, 0),
    })
  }
  return out
}

/** Points still there per 1,000 tiles searched: the "small area, many points" order. */
export function echoDensity(a: EchoArea): number | null {
  return a.tiles ? (a.missingPoints * 1000) / a.tiles : null
}
