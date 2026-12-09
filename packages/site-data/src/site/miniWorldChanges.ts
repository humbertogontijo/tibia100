/**
 * The catalog's mini world changes: the hand-written list in `miniWorldChanges.data.ts`, with each
 * offer resolved to its catalog key. Throws when one doesn't resolve, so a rename on the wiki or
 * a typo shows up in the build instead of quietly dropping the offer.
 */
import type { MiniWorldChangeEntry, SiteCatalog } from '@tibia100/shared/siteData'
import { creatureKey } from '@tibia100/tibia-bazaar/canon'
import { MINI_WORLD_CHANGES } from './miniWorldChanges.data.ts'

type Lists = Pick<SiteCatalog, 'achievement' | 'bestiary' | 'bosstiary' | 'mount'>
type Listed = 'achievement' | 'bestiary' | 'bosstiary' | 'mount'
const LISTED: Listed[] = ['bosstiary', 'bestiary', 'achievement', 'mount']
const lower = (s: string) => s.trim().toLowerCase()

export function siteMiniWorldChanges(c: Lists): MiniWorldChangeEntry[] {
  const byName = (list: readonly { key: string; name: string }[]) => new Map(list.map((e) => [lower(e.name), e.key]))
  const byKey = (list: readonly { key: string }[]) => new Set(list.map((e) => e.key))
  const find: Record<Listed, (name: string) => string | undefined> = {
    achievement: ((m) => (n) => m.get(lower(n)))(byName(c.achievement)),
    mount: ((m) => (n) => m.get(lower(n)))(byName(c.mount)),
    // Creatures by wiki page: "Nomad (Blue)" is the catalog's `nomadblue`, one of three "Nomad"s.
    bestiary: ((s) => (n) => (s.has(creatureKey(n)) ? creatureKey(n) : undefined))(byKey(c.bestiary)),
    bosstiary: ((s) => (n) => (s.has(creatureKey(n)) ? creatureKey(n) : undefined))(byKey(c.bosstiary)),
  }
  const missing: string[] = []
  const out = MINI_WORLD_CHANGES.map((m) => {
    const entry: MiniWorldChangeEntry = { key: creatureKey(m.name), name: m.name, wiki: m.wiki, location: m.location, messages: m.messages }
    if (m.aliases?.length) entry.aliases = m.aliases
    for (const metric of LISTED) {
      const keys = (m[metric] ?? []).map((name) => find[metric](name) ?? (missing.push(`${m.name}: ${metric} "${name}"`), ''))
      if (keys.length) entry[metric] = keys.filter(Boolean)
    }
    return entry
  })
  if (missing.length) throw new Error(`mini world changes: not in the catalog:\n  ${missing.join('\n  ')}`)
  return out
}
