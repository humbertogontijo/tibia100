import achievements from '../generated/v1/achievements'
import bestiary from '../generated/v1/bestiary'
import bosstiary from '../generated/v1/bosstiary'
import items from '../generated/v1/items'
import mounts from '../generated/v1/mounts'
import outfits from '../generated/v1/outfits'
import quests from '../generated/v1/quests'
import updates from '../generated/v1/updates'

import type { AchievementCatalogEntry, BestiaryCatalogEntry, BosstiaryCatalogEntry, PublicWikiCatalog } from './types'

let cached: PublicWikiCatalog | undefined

/** Lazily assembled catalog from parsed `generated/v1` slices (refresh via `bun run wiki:build`). */
export function getPublicWikiCatalog(): PublicWikiCatalog {
  if (cached) return cached
  const achievementBySlug: Record<string, AchievementCatalogEntry> = {}
  const achievementById: Record<string, AchievementCatalogEntry> = {}
  for (const a of achievements as AchievementCatalogEntry[]) {
    achievementBySlug[a.slug] = a
    if (a.achievementId?.trim()) achievementById[a.achievementId.trim()] = a
  }
  cached = {
    achievements: [...(achievements as AchievementCatalogEntry[])],
    achievementBySlug,
    achievementById,
    // JSON literals widen loot pairs to arrays; the generator writes them as pairs.
    bestiary: [...(bestiary as BestiaryCatalogEntry[])],
    bosstiary: [...(bosstiary as BosstiaryCatalogEntry[])],
    outfits: [...outfits],
    mounts: [...mounts],
    items: [...items],
    quests: [...quests],
    updates: [...updates],
  }
  return cached
}

