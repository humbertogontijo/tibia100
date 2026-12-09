import achievements from '@tibia100/data/tibia-wiki/achievements'
import bestiary from '@tibia100/data/tibia-wiki/bestiary'
import bosstiary from '@tibia100/data/tibia-wiki/bosstiary'
import mounts from '@tibia100/data/tibia-wiki/mounts'
import outfits from '@tibia100/data/tibia-wiki/outfits'
import quests from '@tibia100/data/tibia-wiki/quests'
import updates from '@tibia100/data/tibia-wiki/updates'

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
    quests: [...quests],
    updates: [...updates],
  }
  return cached
}

