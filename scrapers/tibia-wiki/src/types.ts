import type { CreatureStats } from '@tibia100/shared/siteData'
import type { AchievementCategory } from './catalog/achievementCategory'

export type { CreatureStats }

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

/** The catalog as `generated/v1` stores it (see `getPublicWikiCatalog`). */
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
  quests: QuestCatalogEntry[]
  /** Game builds and their release days, oldest first. */
  updates: UpdateCatalogEntry[]
}

/** In-memory indexes built from TibiaWiki `generated/v1` modules. */
export type WikiCatalog = {
  achievements: readonly AchievementCatalogEntry[]
  bestiary: readonly BestiaryCatalogEntry[]
  bosstiary: readonly BosstiaryCatalogEntry[]
  outfits: readonly OutfitCatalogEntry[]
  mounts: readonly MountCatalogEntry[]
  quests: readonly QuestCatalogEntry[]
  /** Game builds and their release days, oldest first. */
  updates: readonly UpdateCatalogEntry[]
  /** Catalog payload with indexed lookups (no duplicate raw arrays). */
  achievementBySlug: ReadonlyMap<string, AchievementCatalogEntry>
  bestiaryByName: ReadonlyMap<string, BestiaryCatalogEntry>
  bosstiaryByName: ReadonlyMap<string, BosstiaryCatalogEntry>
  mountBySlug: ReadonlyMap<string, MountCatalogEntry>
  questBySlug: ReadonlyMap<string, QuestCatalogEntry>
}
