/**
 * The catalog's world changes, mini and big: the hand-written lists in `miniWorldChanges.data.ts`
 * and `worldChanges.data.ts`, with each offer resolved to its catalog key. Throws when one doesn't
 * resolve, so a rename on the wiki or a typo shows up in the build instead of quietly dropping the
 * offer.
 */
import type { MiniWorldChangeEntry, SiteCatalog, WorldChangeEntry } from '@tibia100/shared/siteData'
import { creatureKey } from '@tibia100/tibia-bazaar/canon'
import { MINI_WORLD_CHANGES } from './miniWorldChanges.data.ts'
import { WORLD_CHANGES } from './worldChanges.data.ts'

type Listed = 'achievement' | 'bestiary' | 'bosstiary' | 'mount' | 'outfit' | 'quest'
/** What a change offers, by name: monsters by wiki page, the rest by catalog name. */
export type ChangeOffers = Partial<Record<Listed, string[]>>
type Lists = Pick<SiteCatalog, Listed>
const LISTED: Listed[] = ['bosstiary', 'bestiary', 'achievement', 'outfit', 'mount', 'quest']
const lower = (s: string) => s.trim().toLowerCase()

/** Resolves each change's offers to catalog keys; collects the names that don't resolve. */
function offerResolver(c: Lists) {
  const byName = (list: readonly { key: string; name: string }[]) => {
    const m = new Map(list.map((e) => [lower(e.name), e.key]))
    return (n: string) => m.get(lower(n))
  }
  const byMonster = (list: readonly { key: string }[]) => {
    const s = new Set(list.map((e) => e.key))
    // Monsters by wiki page: "Nomad (Blue)" is the catalog's `nomadblue`, one of three "Nomad"s.
    return (n: string) => (s.has(creatureKey(n)) ? creatureKey(n) : undefined)
  }
  const find: Record<Listed, (name: string) => string | undefined> = {
    achievement: byName(c.achievement),
    mount: byName(c.mount),
    outfit: byName(c.outfit),
    quest: byName(c.quest),
    bestiary: byMonster(c.bestiary),
    bosstiary: byMonster(c.bosstiary),
  }
  const missing: string[] = []
  const resolve = (name: string, offers: ChangeOffers): Partial<Record<Listed, string[]>> => {
    const out: Partial<Record<Listed, string[]>> = {}
    for (const metric of LISTED) {
      const keys = (offers[metric] ?? []).map((n) => find[metric](n) ?? (missing.push(`${name}: ${metric} "${n}"`), ''))
      if (keys.length) out[metric] = keys.filter(Boolean)
    }
    return out
  }
  const check = (what: string) => {
    if (missing.length) throw new Error(`${what}: not in the catalog:\n  ${missing.join('\n  ')}`)
  }
  return { resolve, check }
}

export function siteMiniWorldChanges(c: Lists): MiniWorldChangeEntry[] {
  const { resolve, check } = offerResolver(c)
  const out = MINI_WORLD_CHANGES.map((m) => {
    const entry: MiniWorldChangeEntry = { key: creatureKey(m.name), name: m.name, wiki: m.wiki, location: m.location, messages: m.messages }
    if (m.aliases?.length) entry.aliases = m.aliases
    return { ...entry, ...resolve(m.name, m) }
  })
  check('mini world changes')
  return out
}

export function siteWorldChanges(c: Lists): WorldChangeEntry[] {
  const { resolve, check } = offerResolver(c)
  const out = WORLD_CHANGES.map((w) => {
    const entry: WorldChangeEntry = { key: creatureKey(w.name), name: w.name, wiki: w.wiki, location: w.location }
    if (w.keyword) entry.keyword = w.keyword
    return { ...entry, ...resolve(w.name, w) }
  })
  check('world changes')
  return out
}
