/**
 * Canonical keys for every catalog metric. Facts, rarity stats and the web app all speak these:
 *
 * | metric      | key                                   | example                          |
 * |-------------|---------------------------------------|----------------------------------|
 * | achievement | Tibia client achievement id           | `"490"`                          |
 * | bestiary    | lowercase alphanumerics of the name   | `"acolyteofthecult"`             |
 * | bosstiary   | lowercase alphanumerics of the name   | `"ascendingferumbras"`           |
 * | quest       | quest line slug                       | `"the_djinn_war__efreet_faction"`|
 * | outfit      | `lookType:addons` (addons 0–3)        | `"128:3"`                        |
 * | mount       | client mount id                       | `"387"`                          |
 * | item        | client object id                      | `"3043"`                         |
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR } from './paths.ts'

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

type WikiAchievementLite = { achievementId: string | null; name: string; slug: string }

let achievementIndex: Map<string, string> | null = null

/** Achievement name/slug → client id, from the committed wiki catalog. */
export function achievementIdIndex(): Map<string, string> {
  if (achievementIndex) return achievementIndex
  const path = join(DATA_DIR, 'wiki', 'catalog-lite.json')
  const index = new Map<string, string>()
  if (existsSync(path)) {
    const catalog = JSON.parse(readFileSync(path, 'utf8')) as {
      achievements: WikiAchievementLite[]
    }
    for (const a of catalog.achievements) {
      if (!a.achievementId) continue
      index.set(achievementNameKey(a.name), a.achievementId)
      index.set(achievementNameKey(a.slug.replace(/_/g, ' ')), a.achievementId)
    }
  }
  achievementIndex = index
  return index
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
export function isJunkEntry(s: string): boolean {
  return (
    s.startsWith('(') ||
    s.startsWith('[') ||
    /more_entr(y|ies)/.test(s) ||
    /^(achievement_name|quest_line_name)/.test(s)
  )
}
