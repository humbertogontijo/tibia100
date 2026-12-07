import { entryPopulation, holderPct, isCreatureMetric, METRICS, type AnyEntry, type Catalog, type Metric, type OutfitEntry } from '../data/catalog'
import { hasComplete, type Character } from '../data/characters'

export type Owned = { metric: Metric; entry: AnyEntry; pct: number | null; addons?: number }

/** Whether the addons make the outfit complete: both addons, the one Yalaharian allows, or none
 * for outfits that have no addons. */
export function outfitComplete(o: OutfitEntry, addons: number | undefined): boolean {
  if (addons == null) return false
  if (o.addonRule === 'none') return true
  if (o.addonRule === 'one') return addons !== 0
  return addons === 3
}

/** The addons to draw an outfit with when showing it complete: both, the one Yalaharian allows
 * (never both: no character can have that), or none for outfits without addons. */
export function completeAddons(o: OutfitEntry): number {
  return o.addonRule === 'none' ? 0 : o.addonRule === 'one' ? 1 : 3
}

/** How many characters have the outfit complete (see `outfitComplete`). */
export function outfitCompleteHolders(o: OutfitEntry): number | null {
  if (o.holders == null) return null
  if (o.addonRule === 'none') return o.holders
  if (o.addonRule === 'one') return o.addons[0] + o.addons[1] - o.addons[2]
  return o.addons[2]
}

/** Share of characters with the outfit complete: how outfits are ranked. */
export function outfitFullPct(catalog: Catalog, o: OutfitEntry): number | null {
  const n = outfitCompleteHolders(o)
  const pop = entryPopulation(catalog, 'outfit', o)
  return n == null || !pop ? null : (100 * n) / pop
}

/** Rarity of what a character has: the addons it holds (complete, one addon, or the plain outfit). */
export function outfitPct(catalog: Catalog, o: OutfitEntry, addons: number | undefined): number | null {
  if (addons == null) return outfitFullPct(catalog, o)
  if (outfitComplete(o, addons)) return outfitFullPct(catalog, o)
  const pop = entryPopulation(catalog, 'outfit', o)
  if (addons && o.holders != null && pop) return (100 * o.addons[addons === 1 ? 0 : 1]) / pop
  return holderPct(catalog, 'outfit', o)
}

/** What the character has, the way the statistics count it (bestiary / bosstiary: completed). */
export function ownedSet(c: Character, metric: Metric): Set<string> {
  if (isCreatureMetric(metric)) return new Set(c[metric].filter((k) => hasComplete(c, metric, k)))
  return new Set(metric === 'outfit' ? Object.keys(c.outfit) : c[metric])
}

export function ownedEntries(catalog: Catalog, c: Character, metric: Metric): Owned[] {
  if (metric === 'outfit') {
    return Object.entries(c.outfit).flatMap(([key, addons]) => {
      const entry = catalog.index.outfit.get(key)
      return entry ? [{ metric, entry, addons, pct: outfitPct(catalog, entry, addons) }] : []
    })
  }
  return [...ownedSet(c, metric)].flatMap((key) => {
    const entry = (catalog.index[metric] as Map<string, AnyEntry>).get(key)
    return entry ? [{ metric, entry, pct: holderPct(catalog, metric, entry) }] : []
  })
}

/** Rarest first. No data (nobody in the bazaar sample has it) counts as the rarest of all. */
export function byRarity<T extends { pct: number | null; entry: { name: string } }>(a: T, b: T): number {
  if (a.pct == null && b.pct == null) return a.entry.name.localeCompare(b.entry.name)
  if (a.pct == null) return -1
  if (b.pct == null) return 1
  return a.pct - b.pct || a.entry.name.localeCompare(b.entry.name)
}

/** The character's rarest things across every category (no data counts as rarest). */
export function rarestOwned(catalog: Catalog, c: Character, limit: number): Owned[] {
  return METRICS.flatMap((m) => ownedEntries(catalog, c, m))
    .sort(byRarity)
    .slice(0, limit)
}

export function catalogSize(catalog: Catalog, metric: Metric): number {
  return catalog[metric].length
}
