import type { AchievementCategory } from './achievementCategory'

/** TibiaWiki-derived catalog row shapes (split modules in `@tibia100/tibia-wiki/generated/v1`). */

export type AchievementCatalogEntry = {
  slug: string
  /** Tibia client achievement id (`achievementid` on TibiaWiki). */
  achievementId: string | null
  name: string
  grade: number | null
  points: number | null
  secret: boolean
  /** TibiaWiki achievement description (flavor text). */
  description: string | null
  /** How to obtain; may contain wiki link markup `[[Page]]` / `[[Page|Label]]`. */
  spoiler: string | null
  /** TibiaWiki related pages; may contain quest/world-change links. */
  relatedpages: string | null
  /** Inferred from wiki text; heuristic only. */
  category: AchievementCategory
  /** TibiaWiki `implemented`: the game version that added it (`15.40.bc14e9`, `7.8`). */
  implemented?: string | null
}

/** Combat numbers from a creature's TibiaWiki infobox. Absent when the wiki leaves them blank or "?". */
export type CreatureStats = {
  hp?: number
  exp?: number
  armor?: number
  speed?: number
  mitigation?: number
  /** Damage taken per element, in percent (100 = neutral, 0 = immune, over 100 = weak). */
  res?: Partial<Record<CreatureElement, number>>
  /** Loot: item name, and the wiki's rarity (`common`, `uncommon`, `semi-rare`, `rare`, `very rare`). */
  loot?: [string, string | null][]
}

export const CREATURE_ELEMENTS = ['physical', 'fire', 'earth', 'energy', 'ice', 'holy', 'death', 'lifedrain', 'drown'] as const
export type CreatureElement = (typeof CREATURE_ELEMENTS)[number]

export type BestiaryCatalogEntry = CreatureStats & {
  slug: string
  /** TibiaWiki creature `name` (title case). */
  name: string
  bestiaryClass: string | null
  bestiaryLevel: string | null
  /** TibiaWiki `occurrence` ("Very Rare" doubles the charm points); null for ordinary creatures. */
  occurrence?: string | null
  creatureclass: string | null
  location: string | null
  /** TibiaWiki `race_id`: the game's creature id, which the Cyclopedia lists a class in. */
  raceId?: number | null
  /** TibiaWiki `implemented`: the game version that added it (`15.40.bc14e9`, `7.8`). */
  implemented?: string | null
}

export type BosstiaryCatalogEntry = CreatureStats & {
  slug: string
  name: string
  bosstiaryClass: string | null
  creatureclass: string | null
  location: string | null
  /** TibiaWiki `race_id`: the game's creature id. */
  raceId?: number | null
  /** TibiaWiki `implemented`: the game version that added it (`15.40.bc14e9`, `7.8`). */
  implemented?: string | null
}

export type OutfitCatalogEntry = {
  name: string
  male_id: string | null
  female_id: string | null
  primarytype: string | null
  premium: boolean | null
  achievement: string | null
  /** Wiki `bought` field: store purchase (`yes`) vs not (`no`); `null` when absent/unknown. */
  bought: boolean | null
  /** Wiki `store` field: sold in the Tibia Store (`false` when the wiki says no, e.g. Lion of War is
   * bought with Tibiadrome points earned in game). */
  store?: boolean | null
  /** Whether the outfit has addons at all (the wiki `addons` field is missing or "unavailable" when not). */
  has_addons?: boolean
  /** TibiaWiki `outfit` / `addons`: how to get the outfit and its addons (wiki markup). */
  obtain?: string | null
  addons_obtain?: string | null
  /** TibiaWiki `implemented`: the game version that added it (`15.40.bc14e9`, `7.8`). */
  implemented?: string | null
}

export type MountCatalogEntry = {
  slug: string
  name: string
  /** First client mount id from TibiaWiki (`mount_id`, first when comma-separated). */
  mount_id: string | null
  /**
   * All client mount ids for this wiki row (comma-separated `mount_id` in source data
   * — e.g. rented horse variants).
   */
  mount_client_ids: string[]
  speed: number | null
  achievement: string | null
  bought: boolean | null
  /** TibiaWiki `taming_method`: how to get the mount (wiki markup). */
  obtain?: string | null
  /** TibiaWiki `implemented`: the game version that added it (`15.40.bc14e9`, `7.8`). */
  implemented?: string | null
}

/** One game build from TibiaWiki's update pages: when a version went live. */
export type UpdateCatalogEntry = {
  /** As TibiaWiki writes it: `15.40.bc14e9`, `13.30.14423`, `7.8`. */
  version: string
  /** Release day, `YYYY-MM-DD`. */
  date: string
  /** The update's name when its page has one (`Summer Update 2026`): titles are dated by it. */
  name?: string
}

/** TibiaWiki quest (`templateType` Quest). */
export type QuestCatalogEntry = {
  slug: string
  name: string
  premium: boolean | null
  /** Required level hint from the wiki (often `"0"` or a number string). */
  lvl: string | null
  /** Recommended level from the wiki. */
  lvlrec: string | null
  location: string | null
  /** Short story / summary; may contain `[[wiki]]` links. */
  legend: string | null
  /** Rewards text; may contain wiki markup. */
  reward: string | null
  /** e.g. `addon`, `change`, when present. */
  type: string | null
  aka: string | null
  implemented: string | null
  /** TibiaWiki active window (seasonal / recurring availability). */
  time: string | null
  /** TibiaWiki estimated completion time (not used for availability). */
  timealloc: string | null
}

/**
 * TibiaWiki object (`Object` template) with a client `itemid`; bazaar filter keys via
 * {@link bazaarTradeItemKey}. Label/slot tint uses wiki `upgradeclass` when tiered.
 */
export type ItemCatalogEntry = {
  slug: string
  name: string
  /** TibiaWiki `actualname` (lowercase). */
  actualname: string | null
  /** Wiki `upgradeclass` when the item is tiered; otherwise null. */
  upgradeclass: number | null
  /** Primary client id when present (first id if the wiki lists several). */
  itemid: string | null
  levelrequired: number | null
  primarytype: string | null
  objectclass: string | null
  slot: string | null
}

/**
 * Slug for `rarity_catalog` metric `mount` and bazaar mount pick values. Single-id mounts use that id;
 * multi-id wiki rows use comma-joined ids sorted numerically for a stable key.
 */
export function bazaarMountRaritySlug(
  entry: Pick<MountCatalogEntry, 'mount_client_ids'>,
): string | null {
  if (entry.mount_client_ids.length === 0) return null
  if (entry.mount_client_ids.length === 1) return entry.mount_client_ids[0]!
  const sorted = [...entry.mount_client_ids].sort(
    (a, b) => Number(a) - Number(b) || a.localeCompare(b),
  )
  return sorted.join(',')
}

/** Split comma-separated mount tokens from filter/query lists into distinct client ids. */
export function expandCommaSeparatedMountClientIds(tokens: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of tokens) {
    for (const part of t.split(',')) {
      const id = part.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/** Client object id stored in `auction_items.item_key` and `auction_featured_items.item_key`. */
export function bazaarTradeItemKey(entry: ItemCatalogEntry): string | null {
  const k = entry.itemid?.trim()
  return k || null
}

/** JSON-safe shape for the web app (and SSR). */
export type PublicWikiCatalog = {
  achievements: AchievementCatalogEntry[]
  /** Same rows as `achievements`, keyed by storage slug (O(1) lookup). */
  achievementBySlug?: Record<string, AchievementCatalogEntry>
  /** Same rows keyed by Tibia `achievementId` when present. */
  achievementById?: Record<string, AchievementCatalogEntry>
  bestiary: BestiaryCatalogEntry[]
  bosstiary: BosstiaryCatalogEntry[]
  outfits: OutfitCatalogEntry[]
  mounts: MountCatalogEntry[]
  items: ItemCatalogEntry[]
  quests: QuestCatalogEntry[]
  /** Game builds and their release days, oldest first. */
  updates: UpdateCatalogEntry[]
}
