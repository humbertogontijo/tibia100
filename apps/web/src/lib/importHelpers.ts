import { slugifyName, type WikiIndexes } from './wiki'

/** Human-readable achievement title → wiki-style slug (underscores). */
export function achievementNameToSlug(text: string): string {
  const normalized = text
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+\(achievement\)$/i, '')
    .trim()
  return slugifyName(normalized.replace(/\s+/g, ' '))
}

/**
 * Resolve a line of achievement text to a Tibia client achievement id when the wiki catalog is loaded;
 * otherwise falls back to the slug token.
 */
export function resolveAchievementToken(wiki: WikiIndexes | null, line: string): string {
  const trimmed = line.trim()
  if (!trimmed) return ''
  if (/^\d+$/.test(trimmed)) return trimmed
  const slug = achievementNameToSlug(trimmed)
  if (wiki) {
    const bySlug = wiki.achievementBySlug.get(slug)
    if (bySlug?.achievementId) return bySlug.achievementId
    const lower = trimmed.toLowerCase()
    for (const a of wiki.catalog.achievements) {
      if (a.name.toLowerCase() === lower && a.achievementId) return a.achievementId
    }
  }
  return slug
}

export function achievementNamesTextToIds(
  text: string,
  wiki: WikiIndexes | null,
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const id = resolveAchievementToken(wiki, line)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}