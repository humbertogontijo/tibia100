/**
 * Canonical keys for every catalog metric. Facts, rarity stats and the web app all speak these:
 *
 * | metric      | key                                   | example                          |
 * |-------------|---------------------------------------|----------------------------------|
 * | achievement | Tibia client achievement id           | `"490"`                          |
 * | bestiary    | lowercase alphanumerics of the wiki name (`creatureResolve` maps bazaar labels) | `"acolyteofthecult"` / `"butterflyblue"` |
 * | bosstiary   | same as bestiary                      | `"ascendingferumbras"` / `"owincreature"` |
 * | quest       | quest line slug                       | `"the_djinn_war__efreet_faction"`|
 * | outfit      | `lookType:addons` (addons 0–3)        | `"128:3"`                        |
 * | mount       | client mount id                       | `"387"`                          |
 * | item        | client object id                      | `"3043"`                         |
 */
import achievementsWiki from '../../../scrapers/tibia-wiki/generated/v1/achievements.ts'

export function creatureKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function questKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/['`]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
}

/** Normalize an achievement title for name matching (case, quotes, whitespace, punctuation). */
export function achievementNameKey(name: string): string {
  return name
    .replace(/ /g, ' ')
    .toLowerCase()
    .replace(/\s+\(achievement\)$/, '')
    .replace(/[^a-z0-9]/g, '')
}

let achievementIndex: Map<string, string> | null = null

/** Achievement name/slug → client id, from the wiki catalog (`bun run wiki:build`). */
export function achievementIdIndex(): Map<string, string> {
  if (achievementIndex) return achievementIndex
  const index = new Map<string, string>()
  for (const a of achievementsWiki) {
    if (!a.achievementId) continue
    index.set(achievementNameKey(a.name), a.achievementId)
    index.set(achievementNameKey(a.slug.replace(/_/g, ' ')), a.achievementId)
  }
  achievementIndex = index
  return index
}

let achievementNames: Map<string, string> | null = null

/**
 * Client id → achievement title, from the wiki catalog. Only titles that resolve back to the same
 * id are kept, so storing them in place of the id can't change what a fact holds.
 */
export function achievementNameById(): Map<string, string> {
  if (achievementNames) return achievementNames
  const out = new Map<string, string>()
  for (const a of achievementsWiki) {
    if (!a.achievementId || out.has(a.achievementId)) continue
    if (resolveAchievementId(a.name) === a.achievementId) out.set(a.achievementId, a.name)
  }
  achievementNames = out
  return out
}

/**
 * Achievement titles as the auction page shows them → client ids, with the current wiki catalog.
 * Facts keep the titles (`achievement_names`) and ids are worked out when facts are read, so a
 * catalog update (`bun run wiki:build`) reaches every stored auction without fetching it again.
 */
export function achievementIdsFromNames(names: readonly string[]): { ids: string[]; unknown: string[] } {
  const ids = new Set<string>()
  const unknown = new Set<string>()
  for (const n of names) {
    const id = resolveAchievementId(n)
    if (id) ids.add(id)
    else if (n.trim()) unknown.add(n)
  }
  return { ids: [...ids].sort(), unknown: [...unknown].sort() }
}

/** Resolve a title (or legacy name-slug) to an achievement id; numeric ids pass through. */
export function resolveAchievementId(titleOrSlug: string): string | null {
  const t = titleOrSlug.trim()
  if (!t) return null
  if (/^\d+$/.test(t)) return t
  return achievementIdIndex().get(achievementNameKey(t.replace(/_/g, ' '))) ?? null
}

const VOCATIONS = [
  'None',
  'Knight',
  'Elite Knight',
  'Paladin',
  'Royal Paladin',
  'Sorcerer',
  'Master Sorcerer',
  'Druid',
  'Elder Druid',
  'Monk',
  'Exalted Monk',
] as const

/** `Vocation.ELITE_KNIGHT` / `elite knight` / `Elite Knight` → `Elite Knight`. */
export function normalizeVocation(raw: string): string {
  const cleaned = raw
    .replace(/^vocation[.:]\s*/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toLowerCase()
  const hit = VOCATIONS.find((v) => v.toLowerCase() === cleaned)
  return hit ?? raw.trim()
}

export function normalizeSex(raw: string): 'male' | 'female' {
  return /female/i.test(raw) ? 'female' : 'male'
}

/** Strings the old caption parsers leaked into fact lists. */
/**
 * A section's empty-state row stored as if it were an entry ("No Bosstiary entries." →
 * `nobosstiaryentries`, "No quest line finished yet." → `no_quest_line_finished…`). Older parsers
 * kept them; they mean the list is empty, not that the page was misparsed.
 */
export function isPlaceholderEntry(s: string): boolean {
  return /^no(bestiary|bosstiary)entries$/.test(s) || /^no_quest_lines?_finished/.test(s)
}

export function isJunkEntry(s: string): boolean {
  return (
    s.startsWith('(') ||
    s.startsWith('[') ||
    /more_entr(y|ies)/.test(s) ||
    /^(achievement_name|quest_line_name)/.test(s)
  )
}
