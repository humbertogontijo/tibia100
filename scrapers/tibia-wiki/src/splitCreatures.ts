import { creatureDisplayNameToSlug } from '@tibia100/shared/catalog/creatureSlug'
import { CREATURE_ELEMENTS, type CreatureElement, type CreatureStats } from '@tibia100/shared/catalog/wikiCatalogTypes'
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

/** A plain number from an infobox field ("1000", "1.56", "120%"); null for "?", "--", ranges. */
function numField(raw: Record<string, unknown>, key: string): number | null {
  const s = strField(raw, key)?.replace(/%$/, '').replace(/,/g, '')
  if (!s || !/^\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}

/** The wiki's infobox field for each element's damage modifier. */
const ELEMENT_FIELD: Record<CreatureElement, string> = {
  physical: 'physicalDmgMod',
  fire: 'fireDmgMod',
  earth: 'earthDmgMod',
  energy: 'energyDmgMod',
  ice: 'iceDmgMod',
  holy: 'holyDmgMod',
  death: 'deathDmgMod',
  lifedrain: 'hpDrainDmgMod',
  drown: 'drownDmgMod',
}

/** HP, experience, armour, speed, mitigation, element modifiers and loot, where the wiki says. */
export function creatureStats(raw: Record<string, unknown>): CreatureStats {
  const out: CreatureStats = {}
  for (const [k, f] of [['hp', 'hp'], ['exp', 'exp'], ['armor', 'armor'], ['speed', 'speed'], ['mitigation', 'mitigation']] as const) {
    const n = numField(raw, f)
    if (n != null) out[k] = n
  }
  const res: NonNullable<CreatureStats['res']> = {}
  for (const el of CREATURE_ELEMENTS) {
    const n = numField(raw, ELEMENT_FIELD[el])
    if (n != null) res[el] = n
  }
  if (Object.keys(res).length) out.res = res
  if (Array.isArray(raw.loot)) {
    const loot: [string, string | null][] = []
    for (const l of raw.loot) {
      const name = l && typeof l === 'object' ? String((l as { itemName?: unknown }).itemName ?? '').trim() : ''
      if (!name) continue
      const rarity = String((l as { rarity?: unknown }).rarity ?? '').trim().toLowerCase()
      loot.push([name, rarity || null])
    }
    if (loot.length) out.loot = loot
  }
  return out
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
    const stats = creatureStats(raw)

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
        ...stats,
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
        ...stats,
      })
    }
  }

  return { bestiary, bosstiary }
}
