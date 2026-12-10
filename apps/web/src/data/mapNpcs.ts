/**
 * The NPCs the map shows: the ones that stand still (`areas.json`'s `npcs`, the client's map.dat)
 * and the travelling traders where they are now:
 *
 * - Rashid: his spot for today's server day (he moves at server save, 10:00 CET).
 * - Yasir: only while Tibia Observer reports the Oriental Trader mini world change on the world.
 *   The announcement names the towns he may be in, not the one he picked, so he shows in each of
 *   them unless the message names just one.
 */
import { useMemo } from 'react'
import type { AllNotifications } from '@tibia100/tibia-observer'
import { useObserverLive } from '../observer/useObserver'
import { lastServerSaveMs, serverParts } from '../lib/monsterChecks'
import { findPlace, gridOf, subareaAt, useAreas, type AreasFile, type MapTraveler } from './areas'

export type MapNpcSpot = {
  name: string
  x: number
  y: number
  z: number
  /** Subarea id; 0 when none. A travelling NPC is in the subarea of his spot too (`travelerSub`). */
  sub: number
  look?: number[]
  /** For travelling NPCs: why they're here ("today", "one of 3 towns"…), and the town. */
  town?: string
  traveler?: 'rashid' | 'yasir'
  /** Yasir: how many towns he may be in. */
  maybe?: number
}

/** Today's server day of the week (0 Sunday): the day of the last server save. */
export function serverWeekday(now = Date.now()): number {
  const { year, month, day } = serverParts(lastServerSaveMs(now))
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/** The Oriental Trader announcements Observer has: for `world`, or for any world when it's empty. */
export function orientalTrader(all: Partial<AllNotifications> | null | undefined, world: string): { world: string; text: string }[] {
  const out: { world: string; text: string }[] = []
  for (const m of all?.miniWorldChanges ?? []) {
    const text = `${m.title} ${m.body ?? ''}`
    if (!/oriental|yasir/i.test(text)) continue
    if (world && m.world.trim().toLowerCase() !== world.trim().toLowerCase()) continue
    out.push({ world: m.world, text })
  }
  return out
}

/** Where Yasir may be: the towns the announcements name, when they name exactly one; else every town. */
export function yasirSpots(yasir: MapTraveler, texts: string[]): MapTraveler['spots'] {
  const named = yasir.spots.filter((s) => texts.some((t) => t.toLowerCase().includes(s.town.toLowerCase())))
  return named.length === 1 ? named : yasir.spots
}

/**
 * The subarea a traveler's spot is in: the one its tile lies in, else the town's own (Yasir's spots
 * in Carlin and Ankrahmun lie just outside their city's shape). 0 when neither.
 */
export function travelerSub(areas: AreasFile, spot: MapTraveler['spots'][number]): number {
  const id = subareaAt(gridOf(areas), spot.at[0], spot.at[1])
  return id || (findPlace(areas, spot.town)?.subarea?.id ?? 0)
}

function build(areas: AreasFile, weekday: number, yasirTexts: string[] | null): MapNpcSpot[] {
  const list: MapNpcSpot[] = areas.npcs.map(([name, x, y, z, sub, look]) => ({ name, x, y, z, sub, look }))
  for (const t of areas.travelers) {
    const look = t.look ?? undefined
    if (t.name === 'Rashid') {
      const s = t.spots.find((p) => p.day === weekday)
      if (s) list.push({ name: t.name, x: s.at[0], y: s.at[1], z: s.at[2], sub: travelerSub(areas, s), look, town: s.town, traveler: 'rashid' })
    } else if (t.name === 'Yasir' && yasirTexts) {
      const spots = yasirSpots(t, yasirTexts)
      for (const s of spots)
        list.push({ name: t.name, x: s.at[0], y: s.at[1], z: s.at[2], sub: travelerSub(areas, s), look, town: s.town, traveler: 'yasir', maybe: spots.length })
    }
  }
  return list
}

/** The map's NPCs, with Rashid and (when Observer says so for `world`, or any world when empty) Yasir. */
export function useMapNpcs(world: string): MapNpcSpot[] | null {
  const areas = useAreas()
  const { all } = useObserverLive()
  const weekday = serverWeekday()
  const yasir = orientalTrader(all, world)
  const yasirKey = yasir.length ? yasir.map((y) => y.text).join('\n') : null
  return useMemo(
    () => (areas ? build(areas, weekday, yasirKey == null ? null : yasirKey.split('\n')) : null),
    [areas, weekday, yasirKey],
  )
}
