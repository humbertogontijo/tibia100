/** The catalog's yearly events, with the achievements and creatures each one is tied to. */
import achievementsWiki from '@tibia100/data/tibia-wiki/achievements'
import bestiaryWiki from '@tibia100/data/tibia-wiki/bestiary'
import bosstiaryWiki from '@tibia100/data/tibia-wiki/bosstiary'
import { wikiEvents } from '@tibia100/tibia-wiki/events'
import draptor from '@tibia100/data/tibia-draptor/draptor'
import type { EntryBase as Base, SiteCatalog } from '@tibia100/shared/siteData'
import { creatureKey } from '@tibia100/tibia-bazaar/canon'
import { eventCatalog } from '../events.ts'

/** Draptor's event ties (by Draptor id, see `scrapers/game-ids`) as catalog keys, via each entry's `did`. */
function draptorEventKeys(lists: { achievement: readonly Base[]; bestiary: readonly Base[] }) {
  const byDid = (entries: readonly Base[]) => new Map(entries.filter((e) => e.did != null).map((e) => [e.did!, e.key]))
  const ach = byDid(lists.achievement)
  const best = byDid(lists.bestiary)
  const keys = (ids: readonly number[] | undefined, map: Map<number, string>) =>
    (ids ?? []).map((id) => map.get(id)).filter((k): k is string => k != null)
  const events = (draptor as { events?: Record<string, { achievements?: number[]; bestiary?: number[] }> }).events ?? {}
  return Object.fromEntries(
    Object.entries(events).map(([name, ids]) => [name, { achievement: keys(ids.achievements, ach), bestiary: keys(ids.bestiary, best) }]),
  )
}

/** Needs the entries' Draptor ids (`assignGameIds`) first. */
export function siteEvents(c: Pick<SiteCatalog, 'achievement' | 'bestiary' | 'bosstiary'>): SiteCatalog['event'] {
  // Only keys the catalog lists (a creature dropped as junk can't be shown as an event's).
  const keep = <T extends { key: string }>(entries: readonly T[]) => {
    const keys = new Set(entries.map((e) => e.key))
    return (key: string) => keys.has(key)
  }
  const inCatalog = { achievement: keep(c.achievement), bestiary: keep(c.bestiary), bosstiary: keep(c.bosstiary) }
  const event = eventCatalog(wikiEvents(), {
    achievement: achievementsWiki
      .filter((a) => a.achievementId)
      .map((a) => ({ key: String(a.achievementId), text: [a.relatedpages, a.spoiler] }))
      .filter((a) => inCatalog.achievement(a.key)),
    bestiary: bestiaryWiki.map((b) => ({ key: creatureKey(b.name), text: [b.location] })).filter((b) => inCatalog.bestiary(b.key)),
    bosstiary: bosstiaryWiki.map((b) => ({ key: creatureKey(b.name), text: [b.location] })).filter((b) => inCatalog.bosstiary(b.key)),
  }, draptorEventKeys(c))
  for (const e of event.filter((e) => !e.windows.length)) console.log(`event without fixed dates on TibiaWiki: ${e.name} (${e.time})`)
  return event
}
