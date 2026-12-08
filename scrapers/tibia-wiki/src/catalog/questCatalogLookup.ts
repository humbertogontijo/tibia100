import { achievementSlugForStorage } from '../achievementSlug'
import type { PublicWikiCatalog, QuestCatalogEntry } from '../types'

/**
 * Bazaar stores {@link achievementSlugForStorage} of the Tibia HTML cell text; TibiaWiki catalog
 * slugs usually append `_quest` because article titles end with " Quest". Bridge both shapes plus
 * stripped titles and `aka` aliases so compare + rarity % line up.
 */
export function wikiQuestStorageKeys(entry: QuestCatalogEntry): string[] {
  const keys = new Set<string>()
  keys.add(entry.slug)
  keys.add(achievementSlugForStorage(entry.name))

  const stripped = entry.name.replace(/\s+Quest(\s+Line)?\s*$/i, '').trim()
  if (stripped && stripped !== entry.name) {
    keys.add(achievementSlugForStorage(stripped))
  }

  if (entry.aka?.trim()) {
    for (const part of entry.aka.split(/[,;]/)) {
      const p = part.trim()
      if (p) keys.add(achievementSlugForStorage(p))
    }
  }

  return [...keys].filter(Boolean)
}

/** Lowercased auction quest keys → wiki row (first wins on collisions). */
export function buildWikiQuestEntryByAuctionKeyMap(
  catalog: PublicWikiCatalog | null,
): Map<string, QuestCatalogEntry> {
  const m = new Map<string, QuestCatalogEntry>()
  if (!catalog?.quests?.length) return m
  for (const entry of catalog.quests) {
    for (const sk of wikiQuestStorageKeys(entry)) {
      const lk = sk.toLowerCase()
      if (!m.has(lk)) m.set(lk, entry)
    }
  }
  return m
}

export function canonicalWikiQuestSlugForAuctionKey(
  auctionKey: string,
  auctionKeyMap: Map<string, QuestCatalogEntry>,
): string {
  return auctionKeyMap.get(auctionKey.toLowerCase())?.slug ?? auctionKey
}

export function canonicalAuctionQuestSlugSet(
  auctionKeys: Set<string>,
  auctionKeyMap: Map<string, QuestCatalogEntry>,
): Set<string> {
  const out = new Set<string>()
  for (const k of auctionKeys) {
    out.add(canonicalWikiQuestSlugForAuctionKey(k, auctionKeyMap))
  }
  return out
}

/** Whether any auction-side key matches this wiki quest (same logical line). */
export function auctionQuestKeysMatchWikiEntry(
  auctionKeysLower: Set<string>,
  entry: QuestCatalogEntry,
): boolean {
  return wikiQuestStorageKeys(entry).some((sk) => auctionKeysLower.has(sk.toLowerCase()))
}

/** Max population % across every storage alias present in `pctBySlug` (rarity snapshot uses auction keys). */
export function questPopulationPctForWikiEntry(
  pctBySlug: Record<string, number>,
  entry: QuestCatalogEntry,
): number {
  let best = 0
  for (const sk of wikiQuestStorageKeys(entry)) {
    const v = pctBySlug[sk]
    if (typeof v === 'number' && Number.isFinite(v) && v > best) best = v
  }
  return best
}

/** Resolve TibiaWiki quest metadata for a bazaar quest line key (exact slug, then case-insensitive). */
export function resolveQuestCatalogEntry(
  catalog: PublicWikiCatalog | null,
  slug: string,
): QuestCatalogEntry | undefined {
  if (!catalog?.quests?.length) return undefined

  const hit = catalog.quests.find((q) => q.slug === slug)
  if (hit) return hit

  const lower = slug.toLowerCase()
  return catalog.quests.find((q) => q.slug.toLowerCase() === lower)
}

/** Prefer slug match; otherwise map auction-style keys (short Tibia titles, etc.) to the wiki row. */
export function resolveQuestCatalogEntryForAuctionKey(
  catalog: PublicWikiCatalog | null,
  auctionKey: string,
  auctionKeyMap?: Map<string, QuestCatalogEntry>,
): QuestCatalogEntry | undefined {
  return (
    resolveQuestCatalogEntry(catalog, auctionKey) ??
    (auctionKeyMap ?? buildWikiQuestEntryByAuctionKeyMap(catalog)).get(auctionKey.toLowerCase())
  )
}
