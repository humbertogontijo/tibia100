/**
 * Map Char Bazaar creature labels to wiki catalog keys.
 *
 * The auction page prints the in-game name (no "(Blue)" / "(Creature)"). Wiki rows keep those
 * parentheticals, so `creatureKey("Butterfly")` never matches `butterflyblue`. When several wiki
 * rows share one bare label (Butterflies, Horses, Nomads), the page lists one row per started
 * variant with the same text and no race id — we keep every row and assign them to the wiki keys
 * in race-id order (attribution of which color is which is best-effort).
 */
import bestiaryWiki from '../../../scrapers/tibia-wiki/generated/v1/bestiary.ts'
import bosstiaryWiki from '../../../scrapers/tibia-wiki/generated/v1/bosstiary.ts'
import { bareCreatureKey } from '@tibia100/shared/catalog/creatureSlug'
import { creatureKey } from './canon.ts'

export type CreatureMetric = 'bestiary' | 'bosstiary'

type WikiRow = { name: string; raceId?: number | null }

type Group = {
  /** Catalog keys for this bare bazaar label, lowest race id first. */
  keys: string[]
}

function groupsFrom(rows: readonly WikiRow[]): Map<string, Group> {
  const byBare = new Map<string, { key: string; race: number }[]>()
  for (const row of rows) {
    const full = creatureKey(row.name)
    const bare = bareCreatureKey(row.name)
    if (!full || bare === full) continue
    const list = byBare.get(bare) ?? []
    list.push({ key: full, race: row.raceId ?? Number.MAX_SAFE_INTEGER })
    byBare.set(bare, list)
  }
  const out = new Map<string, Group>()
  for (const [bare, list] of byBare) {
    list.sort((a, b) => a.race - b.race || a.key.localeCompare(b.key))
    out.set(bare, { keys: list.map((x) => x.key) })
  }
  return out
}

const GROUPS: Record<CreatureMetric, Map<string, Group>> = {
  bestiary: groupsFrom(bestiaryWiki),
  bosstiary: groupsFrom(bosstiaryWiki),
}

/** Bare bazaar key → catalog key when exactly one wiki row uses that bare label. */
const ALIAS: Record<CreatureMetric, Map<string, string>> = {
  bestiary: new Map(),
  bosstiary: new Map(),
}

for (const metric of ['bestiary', 'bosstiary'] as const) {
  for (const [bare, group] of GROUPS[metric]) {
    if (group.keys.length === 1) ALIAS[metric].set(bare, group.keys[0]!)
  }
}

/** Catalog keys that share a bare bazaar label (Butterfly ×3, …). */
export function creatureVariantGroup(metric: CreatureMetric, bareKey: string): string[] | null {
  const keys = GROUPS[metric].get(bareKey)?.keys
  return keys && keys.length > 1 ? keys : null
}

/** Rewrite a stored creature key: 1:1 wiki disambiguators only (`fish` → `fishcreature`). */
export function canonicalizeCreatureKey(metric: CreatureMetric, key: string): string {
  const k = creatureKey(key)
  return ALIAS[metric].get(k) ?? k
}

export function canonicalizeCreatureKeys(metric: CreatureMetric, keys: readonly string[]): string[] {
  return [...new Set(keys.map((k) => canonicalizeCreatureKey(metric, k)).filter(Boolean))].sort()
}

type ProgressRow<T> = { name: string; value: T }

/**
 * Fold bazaar progress rows onto catalog keys. Duplicate bare names (three "Butterfly" rows) are
 * assigned to that label's wiki variants in race-id order, richest progress first.
 */
export function resolveCreatureProgress<T>(
  metric: CreatureMetric,
  rows: readonly ProgressRow<T>[],
  rank: (value: T) => number,
): Record<string, T> {
  const buckets = new Map<string, T[]>()
  for (const row of rows) {
    const bare = creatureKey(row.name)
    if (!bare) continue
    const list = buckets.get(bare) ?? []
    list.push(row.value)
    buckets.set(bare, list)
  }

  const out: Record<string, T> = {}
  for (const [bare, values] of buckets) {
    const group = GROUPS[metric].get(bare)
    if (!group) {
      out[bare] = values[values.length - 1]!
      continue
    }
    if (group.keys.length === 1) {
      out[group.keys[0]!] = values[values.length - 1]!
      continue
    }
    const ranked = [...values].sort((a, b) => rank(b) - rank(a))
    const n = Math.min(ranked.length, group.keys.length)
    for (let i = 0; i < n; i++) out[group.keys[i]!] = ranked[i]!
  }
  return out
}

/** `[step, kills, mastery]`, plus `echo` (Echo Warden killed, 0/1) when the page has that column. */
export type BestiaryProgress = [number, number, number] | [number, number, number, number]

export function resolveBestiaryProgress(
  rows: readonly { name: string; step: number; kills: number; mastery: number; echo?: number }[],
): Record<string, BestiaryProgress> {
  const resolved = resolveCreatureProgress(
    'bestiary',
    rows.map((r) => ({
      name: r.name,
      value: (r.echo == null ? [r.step, r.kills, r.mastery] : [r.step, r.kills, r.mastery, r.echo]) as BestiaryProgress,
    })),
    ([step, kills, mastery, echo]) => step * 1_000_000 + kills * 4 + mastery * 2 + (echo ?? 0),
  )
  return resolved
}

export function resolveBosstiaryProgress(
  rows: readonly { name: string; step: number; kills: number }[],
): Record<string, [number, number]> {
  return resolveCreatureProgress(
    'bosstiary',
    rows.map((r) => ({ name: r.name, value: [r.step, r.kills] as [number, number] })),
    ([step, kills]) => step * 1_000_000 + kills,
  )
}
