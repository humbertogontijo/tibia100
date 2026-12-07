import { creatureDisplayNameToSlug } from '@tibia100/shared/catalog/creatureSlug'
import type { BestiaryCatalogEntry, BosstiaryCatalogEntry } from './types'

function strField(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key]
  if (v == null) return null
  const s = String(v).trim()
  return s === '' ? null : s
}

function intField(raw: Record<string, unknown>, key: string): number | null {
  const n = Number(strField(raw, key))
  return Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Maps TibiaWiki expanded `creatures` API rows into bestiary / bosstiary catalog rows.
 *
 * - Bestiary row: non-empty `bestiaryclass` (slug/name from creature; includes `bestiarylevel` when present).
 * - Bosstiary row: non-empty `bosstiaryclass`.
 * - A creature may appear in both lists when both fields are set.
 */
export function splitExpandedCreatures(creaturesRaw: unknown): {
  bestiary: BestiaryCatalogEntry[]
  bosstiary: BosstiaryCatalogEntry[]
} {
  if (!Array.isArray(creaturesRaw)) {
    throw new Error('creatures expand JSON must be an array')
  }

  const bestiary: BestiaryCatalogEntry[] = []
  const bosstiary: BosstiaryCatalogEntry[] = []

  for (const row of creaturesRaw) {
    if (!row || typeof row !== 'object') continue
    const raw = row as Record<string, unknown>
    if (raw.templateType !== 'Creature') continue

    const displayName = String(raw.name ?? raw.actualname ?? '').trim()
    if (!displayName) continue

    const slug = creatureDisplayNameToSlug(displayName)
    if (!slug) continue

    const bestiaryClass = strField(raw, 'bestiaryclass')
    const bosstiaryClass = strField(raw, 'bosstiaryclass')
    const creatureclass = strField(raw, 'creatureclass')
    const location = strField(raw, 'location')
    const raceId = intField(raw, 'race_id')
    const implemented = strField(raw, 'implemented') ?? strField(raw, 'implementation')

    if (bestiaryClass) {
      bestiary.push({
        slug,
        name: displayName,
        bestiaryClass,
        bestiaryLevel: strField(raw, 'bestiarylevel'),
        occurrence: strField(raw, 'occurrence'),
        creatureclass,
        location,
        raceId,
        implemented,
      })
    }

    if (bosstiaryClass) {
      bosstiary.push({
        slug,
        name: displayName,
        bosstiaryClass,
        creatureclass,
        location,
        raceId,
        implemented,
      })
    }
  }

  return { bestiary, bosstiary }
}
