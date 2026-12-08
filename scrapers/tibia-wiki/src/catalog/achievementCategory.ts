/**
 * Heuristic achievement buckets inferred from TibiaWiki Achievement fields
 * (`relatedpages`, `spoiler`, `description`, `name`). Order of rules matters.
 */

export const ACHIEVEMENT_CATEGORIES = [
  'mini_world_change',
  'world_change',
  'world_quest',
  'world_task',
  'cyclopedia_map',
  'bestiary',
  'umbral',
  'weapon_proficiency',
  'paw_and_fur',
  'bigfoots_burden',
  'hive',
  'outfits',
  'mounts',
  'raid',
  'quest',
  'misc',
] as const

export type AchievementCategory = (typeof ACHIEVEMENT_CATEGORIES)[number]

export type AchievementCategoryInput = {
  name: string
  spoiler: string | null
  description: string | null
  relatedpages: string | null
}

function joinHaystack(input: AchievementCategoryInput): string {
  const parts = [
    input.relatedpages ?? '',
    input.spoiler ?? '',
    input.description ?? '',
    input.name ?? '',
  ]
  return parts.join('\n')
}

/**
 * First matching rule wins (most specific before broad).
 */
export function inferAchievementCategory(input: AchievementCategoryInput): AchievementCategory {
  const raw = joinHaystack(input)
  const s = raw.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!s) return 'misc'

  if (/\bmini\b[\s\S]{0,80}\bworld\s+change\b|\bworld\s+change\b[\s\S]{0,80}\bmini\b/i.test(raw)) {
    return 'mini_world_change'
  }
  if (s.includes('world change')) {
    return 'world_change'
  }
  if (s.includes('world quest')) {
    return 'world_quest'
  }
  if (s.includes('world task')) {
    return 'world_task'
  }
  if (
    (s.includes('cyclopedia') && (s.includes('map') || s.includes('cartograph'))) ||
    /\bcyclopedia\b.*\bmap\b|\bmap\b.*\bcyclopedia\b/i.test(s)
  ) {
    return 'cyclopedia_map'
  }
  if (
    s.includes('bestiary') ||
    /\bfully\s+unlocked\b.*\b(monster|creatures?|cyclopedia)\b/i.test(s) ||
    /\b100\s+hard\s+monsters\b/i.test(s) ||
    /\bpristine\b.*\bharmony\b/i.test(s)
  ) {
    return 'bestiary'
  }
  if (/\bumbral\b/i.test(s)) {
    return 'umbral'
  }
  if (
    /\bweapon\s+proficien/i.test(s) ||
    /\bwell-honed\s+arsenal\b/i.test(s) ||
    /\barsenal\s+of\s+war\b/i.test(s) ||
    /\bexpertise\s+in\s+weapon/i.test(s) ||
    /\bweaponry\s+reaches\b/i.test(s) ||
    /\bweapon\s+mastery\b/i.test(s)
  ) {
    return 'weapon_proficiency'
  }
  if (
    /\bpaw\s*(and|&)\s*fur\b/i.test(s) ||
    /\bpaw\s+and\s+fur\b/i.test(s) ||
    /\bsociety\b.*\bfur\b|\bfur\b.*\bsociety\b/i.test(s) ||
    /\bpwned\b.*\bfur\b/i.test(s)
  ) {
    return 'paw_and_fur'
  }
  if (/\bbigfoot\b|bigfoot'?s\s+burden/i.test(s)) {
    return 'bigfoots_burden'
  }
  if (/\bthe\s+hive\b|running\s+the\s+hive|insectoid.*hive|hive\s+gate/i.test(s)) {
    return 'hive'
  }
  if (
    /\[\[[^\]]*outfit/i.test(raw) ||
    /\boutfits?\b.*\baddon|\baddon\b.*\boutfits?\b/i.test(s) ||
    /\bwearing\b.*\boutfit/i.test(s)
  ) {
    return 'outfits'
  }
  if (/\bmounts?\b/i.test(s) && !/\bamount\b/i.test(s)) {
    return 'mounts'
  }
  if (/\braids?\b/i.test(s) || /\bboss\s+raid\b/i.test(s)) {
    return 'raid'
  }
  if (
    /\bquest\b/i.test(s) &&
    /\b(complete|complet|finish|finishing|obtainable|started|walkthrough)\b/i.test(s)
  ) {
    return 'quest'
  }

  return 'misc'
}
