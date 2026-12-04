import type { LocalCharacter } from './types'
import { rarityPct, type RarityMaps, type RarityMetric } from './rarity'
import {
  lookupAchievementName,
  lookupBestiaryName,
  lookupBosstiaryName,
  lookupQuestName,
  type WikiIndexes,
} from './wiki'

export type CompareRowBase = {
  key: string
  name: string
  populationPct: number | null
  onA: boolean
  onB: boolean
}

export type AchievementCompareRow = CompareRowBase & {
  category: string
  grade: number | null
  points: number | null
}

export type HuntCompareRow = CompareRowBase

function unionKeys(a: readonly string[], b: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const k of [...a, ...b]) {
    if (seen.has(k)) continue
    seen.add(k)
    out.push(k)
  }
  return out
}

function has(set: readonly string[], key: string): boolean {
  return set.includes(key)
}

function sortByName<T extends { name: string }>(rows: T[]): T[] {
  return [...rows].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }))
}

function sortByRarityThenName<T extends { populationPct: number | null; name: string }>(
  rows: T[],
): T[] {
  return [...rows].sort((x, y) => {
    const ax = x.populationPct
    const ay = y.populationPct
    if (ax == null && ay == null) return x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })
    if (ax == null) return 1
    if (ay == null) return -1
    if (ax !== ay) return ax - ay
    return x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })
  })
}

export function buildAchievementCompareRows(
  charA: LocalCharacter | null,
  charB: LocalCharacter | null,
  rarity: RarityMaps,
  wiki: WikiIndexes,
): AchievementCompareRow[] {
  const idsA = charA?.achievementIds ?? []
  const idsB = charB?.achievementIds ?? []
  const keys = unionKeys(idsA, idsB)
  const rows: AchievementCompareRow[] = keys.map((key) => {
    const meta =
      wiki.achievementById.get(key) ?? wiki.achievementBySlug.get(key) ?? null
    const rarityKey = meta?.achievementId ?? key
    return {
      key,
      name: meta?.name ?? lookupAchievementName(wiki, key),
      category: meta?.category ?? '',
      grade: meta?.grade ?? null,
      points: meta?.points ?? null,
      populationPct: rarityPct(rarity, 'achievement', rarityKey),
      onA: has(idsA, key),
      onB: has(idsB, key),
    }
  })
  return sortByRarityThenName(rows)
}

export function buildBestiaryCompareRows(
  charA: LocalCharacter | null,
  charB: LocalCharacter | null,
  rarity: RarityMaps,
  wiki: WikiIndexes,
): HuntCompareRow[] {
  return buildSlugCompareRows(
    charA?.bestiarySlugs ?? [],
    charB?.bestiarySlugs ?? [],
    'bestiary',
    rarity,
    wiki,
    lookupBestiaryName,
  )
}

export function buildBosstiaryCompareRows(
  charA: LocalCharacter | null,
  charB: LocalCharacter | null,
  rarity: RarityMaps,
  wiki: WikiIndexes,
): HuntCompareRow[] {
  return buildSlugCompareRows(
    charA?.bosstiarySlugs ?? [],
    charB?.bosstiarySlugs ?? [],
    'bosstiary',
    rarity,
    wiki,
    lookupBosstiaryName,
  )
}

export function buildQuestCompareRows(
  charA: LocalCharacter | null,
  charB: LocalCharacter | null,
  rarity: RarityMaps,
  wiki: WikiIndexes,
): HuntCompareRow[] {
  return buildSlugCompareRows(
    charA?.questKeys ?? [],
    charB?.questKeys ?? [],
    'quest',
    rarity,
    wiki,
    lookupQuestName,
  )
}

function buildSlugCompareRows(
  slugsA: string[],
  slugsB: string[],
  metric: RarityMetric,
  rarity: RarityMaps,
  wiki: WikiIndexes,
  nameFn: (wiki: WikiIndexes, slug: string) => string,
): HuntCompareRow[] {
  const keys = unionKeys(slugsA, slugsB)
  const rows = keys.map((key) => ({
    key,
    name: nameFn(wiki, key),
    populationPct: rarityPct(rarity, metric, key),
    onA: has(slugsA, key),
    onB: has(slugsB, key),
  }))
  return sortByName(rows)
}

export type TopRareEntry = {
  metric: RarityMetric
  slug: string
  name: string
  populationPct: number
  holderCount: number
}

export function topRarestByMetric(
  metric: RarityMetric,
  rarity: RarityMaps,
  wiki: WikiIndexes,
  limit: number,
): TopRareEntry[] {
  const map = rarity.byMetric.get(metric)
  if (!map) return []
  const rows = [...map.values()]
    .map((row) => {
      const pct =
        typeof row.population_pct === 'number' && Number.isFinite(row.population_pct)
          ? row.population_pct
          : rarity.populationN > 0
            ? (row.holder_count / rarity.populationN) * 100
            : null
      if (pct == null) return null
      return {
        metric,
        slug: row.slug,
        name: displayNameForMetric(metric, row.slug, wiki),
        populationPct: pct,
        holderCount: row.holder_count,
      }
    })
    .filter((r): r is TopRareEntry => r != null)
  rows.sort((a, b) => a.populationPct - b.populationPct || a.name.localeCompare(b.name))
  return rows.slice(0, limit)
}

function displayNameForMetric(metric: RarityMetric, slug: string, wiki: WikiIndexes): string {
  switch (metric) {
    case 'achievement':
      return lookupAchievementName(wiki, slug)
    case 'bestiary':
      return lookupBestiaryName(wiki, slug)
    case 'bosstiary':
      return lookupBosstiaryName(wiki, slug)
    case 'quest':
      return lookupQuestName(wiki, slug)
    case 'mount':
      return wiki.mountById.get(slug)?.name ?? slug
    case 'outfit':
      return wiki.outfitBySlug.get(slug)?.name ?? slug
    default:
      return slug
  }
}