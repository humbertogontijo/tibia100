/**
 * The catalog's raids: TibiaWiki's raid pages (`data/tibia-wiki/v1/raids.ts`) with each creature
 * resolved to its bosstiary or bestiary key. A creature the catalog doesn't list is dropped (and
 * logged), and so is a raid left with none. A seasonal raid names its event (see `RaidEntry.event`).
 */
import raidsWiki from '@tibia100/data/tibia-wiki/raids'
import type { RaidEntry, SiteCatalog } from '@tibia100/shared/siteData'
import { creatureKey } from '@tibia100/tibia-bazaar/canon'

export function siteRaids(c: Pick<SiteCatalog, 'bestiary' | 'bosstiary' | 'event'>): RaidEntry[] {
  const eventKey = new Map(c.event.map((e) => [e.name.toLowerCase(), e.key]))
  const boss = new Set(c.bosstiary.map((e) => e.key))
  const best = new Set(c.bestiary.map((e) => e.key))
  const missing: string[] = []
  const out: RaidEntry[] = []
  for (const r of raidsWiki) {
    const entry: RaidEntry = { key: r.slug, name: r.name, area: r.area }
    if (r.subarea) entry.subarea = r.subarea
    if (r.messages.length) entry.messages = r.messages
    if (r.event) {
      const key = eventKey.get(r.event.toLowerCase())
      entry.event = key ? { name: r.event, key } : { name: r.event }
    }
    for (const name of r.creatures) {
      // "Monk (Creature)" is the catalog's `monk`; "Nomad (Basic)" stays `nomadbasic`.
      const key = [creatureKey(name), creatureKey(name.replace(/\s*\((?:creature|npc)\)$/i, ''))].find((k) => boss.has(k) || best.has(k))
      if (!key) missing.push(`${r.name}: ${name}`)
      else if (boss.has(key)) (entry.bosstiary ??= []).push(key)
      else (entry.bestiary ??= []).push(key)
    }
    if (entry.bosstiary || entry.bestiary) out.push(entry)
  }
  if (missing.length) console.log(`raids: ${missing.length} creatures not in the catalog: ${missing.slice(0, 12).join('; ')}`)
  return out
}
