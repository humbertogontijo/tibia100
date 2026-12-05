import { creatureDisplayNameToSlug } from '@tibia100/shared/catalog/creatureSlug'

/** Mirrors `achievementSlugForStorage` in `@tibia100/shared` (avoid circular imports). */
const ACHIEVEMENT_SLUG_MAX_LEN = 200

function djb2Hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) {
    h = (h * 33) ^ s.charCodeAt(i)
  }
  return (h >>> 0).toString(36).padStart(8, '0').slice(0, 8)
}

function achievementTextToSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
}

function normalizeStorageSlug(slug: string): string {
  const base = slug.trim()
  if (!base) return ''
  if (base.length <= ACHIEVEMENT_SLUG_MAX_LEN) return base
  const h = djb2Hash(base)
  return `${base.slice(0, ACHIEVEMENT_SLUG_MAX_LEN - 9)}_${h}`
}

export function achievementSlugForStorage(title: string): string {
  return normalizeStorageSlug(achievementTextToSlug(title))
}

export function creatureSlugFromWiki(j: {
  bestiaryname?: string | null
  actualname?: string | null
  name?: string | null
}): string {
  const displayName = String(j.name ?? j.actualname ?? '').trim()
  if (!displayName) return ''
  return creatureDisplayNameToSlug(displayName)
}
