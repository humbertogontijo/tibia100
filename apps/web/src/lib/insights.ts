import { holderPct, METRICS, type AnyEntry, type Catalog, type Metric, type OutfitEntry } from '../data/catalog'
import type { Character } from '../data/characters'

export type Owned = { metric: Metric; entry: AnyEntry; pct: number | null; addons?: number }

/** Outfit rarity: with both addons, the rarer "full addons" population applies. */
export function outfitPct(catalog: Catalog, o: OutfitEntry, addons: number | undefined): number | null {
  if (addons === 3 && o.holders != null) {
    const pop = catalog.population.outfit
    return pop ? (100 * o.addons[2]) / pop : null
  }
  return holderPct(catalog, 'outfit', o)
}

export function ownedSet(c: Character, metric: Metric): Set<string> {
  return new Set(metric === 'outfit' ? Object.keys(c.outfit) : c[metric])
}

export function ownedEntries(catalog: Catalog, c: Character, metric: Metric): Owned[] {
  if (metric === 'outfit') {
    return Object.entries(c.outfit).flatMap(([key, addons]) => {
      const entry = catalog.index.outfit.get(key)
      return entry ? [{ metric, entry, addons, pct: outfitPct(catalog, entry, addons) }] : []
    })
  }
  return c[metric].flatMap((key) => {
    const entry = (catalog.index[metric] as Map<string, AnyEntry>).get(key)
    return entry ? [{ metric, entry, pct: holderPct(catalog, metric, entry) }] : []
  })
}

export function byRarity<T extends { pct: number | null; entry: { name: string } }>(a: T, b: T): number {
  if (a.pct == null && b.pct == null) return a.entry.name.localeCompare(b.entry.name)
  if (a.pct == null) return 1
  if (b.pct == null) return -1
  return a.pct - b.pct || a.entry.name.localeCompare(b.entry.name)
}

/** The character's rarest things across every category (entries with known, non-zero rarity). */
export function rarestOwned(catalog: Catalog, c: Character, limit: number): Owned[] {
  return METRICS.flatMap((m) => ownedEntries(catalog, c, m))
    .filter((o) => o.pct != null)
    .sort(byRarity)
    .slice(0, limit)
}

export function catalogSize(catalog: Catalog, metric: Metric): number {
  return catalog[metric].length
}
