/**
 * Monsters the game gives one name (three Nomads, Horses and Butterflies). The Char Bazaar lists
 * them by that name alone, one row per variant started, in no telling order: the archive's
 * importer places the rows by a guess (the most progress on the lowest race id). Only the player
 * knows which is which; these helpers let them say.
 */
import type { Catalog } from '../data/catalog'
import { isSnapshotId } from '../data/characters'
import type { BazaarMatch } from '../data/lookup'
import { raceOf } from './gameOrder'

/** One bazaar row of a shared name: where the guess put it, and what the auction showed. */
export type VariantRow = { key: string; step: number | null; animus: boolean; echo: boolean }
export type VariantGroup = { name: string; keys: string[]; rows: VariantRow[] }

const groupsCache = new WeakMap<Catalog, string[][]>()

/** The catalog's bestiary keys that share a name, each group in race id order. */
export function variantGroups(catalog: Catalog): string[][] {
  let groups = groupsCache.get(catalog)
  if (!groups) {
    const byName = new Map<string, typeof catalog.bestiary>()
    for (const e of catalog.bestiary) byName.set(e.name, [...(byName.get(e.name) ?? []), e])
    groups = [...byName.values()].filter((g) => g.length > 1).map((g) => [...g].sort((a, b) => raceOf(a) - raceOf(b)).map((e) => e.key))
    groupsCache.set(catalog, groups)
  }
  return groups
}

/** A variant's name with the wiki's word for which one it is ("Nomad (Blue)"); others' plain name. */
export function variantLabel(entry: { name: string; wiki?: string }): string {
  return entry.wiki?.startsWith(`${entry.name} (`) ? entry.wiki : entry.name
}

/** Whether a key is one of several monsters with its name: a bazaar reading of it is a guess. */
export function isGuessedVariant(catalog: Catalog, key: string): boolean {
  return variantGroups(catalog).some((g) => g.includes(key))
}

/**
 * For a bazaar snapshot (`isSnapshotId`): the shared names whose variants
 * it holds, each placed by the archive's guess. Nothing for any other character.
 */
export function guessedNames(catalog: Catalog, character: { id: string; bestiary: string[] }): string[] {
  if (!isSnapshotId(character.id)) return []
  return variantGroups(catalog)
    .filter((g) => g.some((k) => character.bestiary.includes(k)))
    .map((g) => catalog.index.bestiary.get(g[0]!)!.name)
}

/** The shared-name monsters an auction lists, with what it showed for each row. */
export function auctionVariants(catalog: Catalog, match: BazaarMatch): VariantGroup[] {
  const animus = new Set(match.animus ?? [])
  const echo = new Set(match.echo ?? [])
  const out: VariantGroup[] = []
  for (const keys of variantGroups(catalog)) {
    const rows = keys
      .filter((k) => match.bestiary.includes(k))
      .map((key) => ({ key, step: match.steps.bestiary[key] ?? null, animus: animus.has(key), echo: echo.has(key) }))
    if (rows.length) out.push({ name: catalog.index.bestiary.get(keys[0]!)!.name, keys, rows })
  }
  return out
}

/** The match with rows moved to the variants the player picked (`picked`: guessed key → key). */
export function placeVariants(match: BazaarMatch, picked: Record<string, string>): BazaarMatch {
  const to = (k: string) => picked[k] ?? k
  const moved = Object.keys(picked).filter((k) => picked[k] !== k)
  if (!moved.length) return match
  const steps: Record<string, number> = {}
  for (const [k, v] of Object.entries(match.steps.bestiary)) steps[to(k)] = v
  return {
    ...match,
    bestiary: match.bestiary.map(to),
    steps: { ...match.steps, bestiary: steps },
    animus: match.animus?.map(to) ?? null,
    echo: match.echo?.map(to) ?? null,
  }
}

/**
 * Picks `variant` for the row now at `row`; a row that had it takes the row's old one, so two
 * rows never share a variant.
 */
export function pickVariant(picked: Record<string, string>, rows: string[], row: string, variant: string): Record<string, string> {
  const now = (k: string) => picked[k] ?? k
  const next = { ...picked, [row]: variant }
  const other = rows.find((r) => r !== row && now(r) === variant)
  if (other) next[other] = now(row)
  return next
}
