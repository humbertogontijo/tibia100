import type {
  AchievementCatalogEntry,
  BestiaryCatalogEntry,
  BosstiaryCatalogEntry,
  ItemCatalogEntry,
  MountCatalogEntry,
  OutfitCatalogEntry,
  QuestCatalogEntry,
  UpdateCatalogEntry,
} from '@tibia100/shared/catalog/wikiCatalogTypes'

export type {
  AchievementCatalogEntry,
  BestiaryCatalogEntry,
  BosstiaryCatalogEntry,
  ItemCatalogEntry,
  MountCatalogEntry,
  OutfitCatalogEntry,
  QuestCatalogEntry,
  PublicWikiCatalog,
  UpdateCatalogEntry,
} from '@tibia100/shared/catalog/wikiCatalogTypes'

/** In-memory indexes built from TibiaWiki `generated/v1` modules. */
export type WikiCatalog = {
  achievements: readonly AchievementCatalogEntry[]
  bestiary: readonly BestiaryCatalogEntry[]
  bosstiary: readonly BosstiaryCatalogEntry[]
  outfits: readonly OutfitCatalogEntry[]
  mounts: readonly MountCatalogEntry[]
  items: readonly ItemCatalogEntry[]
  quests: readonly QuestCatalogEntry[]
  /** Game builds and their release days, oldest first. */
  updates: readonly UpdateCatalogEntry[]
  /** Catalog payload with indexed lookups (no duplicate raw arrays). */
  achievementBySlug: ReadonlyMap<string, AchievementCatalogEntry>
  bestiaryByName: ReadonlyMap<string, BestiaryCatalogEntry>
  bosstiaryByName: ReadonlyMap<string, BosstiaryCatalogEntry>
  mountBySlug: ReadonlyMap<string, MountCatalogEntry>
  itemBySlug: ReadonlyMap<string, ItemCatalogEntry>
  questBySlug: ReadonlyMap<string, QuestCatalogEntry>
}
