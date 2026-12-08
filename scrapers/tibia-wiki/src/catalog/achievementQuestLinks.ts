import { achievementSlugForStorage } from '../achievementSlug'
import { decodeHtmlEntities } from '../htmlEntities'
import { extractWikiLinkPages } from '../wikiMarkup'
import type { AchievementCategory } from './achievementCategory'
import {
  resolveQuestCatalogEntry,
  wikiQuestStorageKeys,
} from './questCatalogLookup'
import type {
  AchievementCatalogEntry,
  PublicWikiCatalog,
  QuestCatalogEntry,
} from '../types'

export type AchievementQuestLinkMaps = {
  achievementIdToQuestSlugs: ReadonlyMap<string, readonly string[]>
  questSlugToAchievementIds: ReadonlyMap<string, readonly string[]>
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set([...values].filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

function pushMapList(map: Map<string, string[]>, key: string, value: string) {
  const prev = map.get(key)
  if (prev) {
    if (!prev.includes(value)) prev.push(value)
  } else {
    map.set(key, [value])
  }
}

/** Lowercased quest page title / alias → canonical wiki quest slug. */
export function buildQuestPageTitleIndex(
  catalog: Pick<PublicWikiCatalog, 'quests'>,
): Map<string, string> {
  const m = new Map<string, string>()
  for (const entry of catalog.quests) {
    m.set(entry.name.toLowerCase(), entry.slug)
    m.set(entry.slug.toLowerCase(), entry.slug)
    for (const key of wikiQuestStorageKeys(entry)) {
      m.set(key.toLowerCase(), entry.slug)
    }
    const stripped = entry.name.replace(/\s+Quest(\s+Line)?\s*$/i, '').trim()
    if (stripped) m.set(stripped.toLowerCase(), entry.slug)
  }
  return m
}

export function resolveQuestSlugFromWikiPageTitle(
  pageTitle: string,
  questPageIndex: Map<string, string>,
  catalog: Pick<PublicWikiCatalog, 'quests'>,
): string | null {
  const decoded = decodeHtmlEntities(pageTitle.trim())
  if (!decoded) return null

  const direct = questPageIndex.get(decoded.toLowerCase())
  if (direct) return direct

  const slug = achievementSlugForStorage(decoded)
  const hit = resolveQuestCatalogEntry(catalog as PublicWikiCatalog, slug)
  return hit?.slug ?? null
}

export function linkedQuestSlugsForAchievement(
  entry: Pick<AchievementCatalogEntry, 'spoiler' | 'description'> & {
    relatedpages?: string | null
  },
  questPageIndex: Map<string, string>,
  catalog: Pick<PublicWikiCatalog, 'quests'>,
): string[] {
  const pages = extractWikiLinkPages(entry.spoiler, entry.description, entry.relatedpages)
  const slugs: string[] = []
  for (const page of pages) {
    const slug = resolveQuestSlugFromWikiPageTitle(page, questPageIndex, catalog)
    if (slug) slugs.push(slug)
  }
  return sortedUnique(slugs)
}

/** Maps Tibia client achievement ids ↔ wiki quest slugs via spoiler/description/relatedpages links. */
export function buildAchievementQuestLinkMaps(
  catalog: Pick<PublicWikiCatalog, 'achievements' | 'quests'>,
): AchievementQuestLinkMaps {
  const questPageIndex = buildQuestPageTitleIndex(catalog)
  const achievementIdToQuestSlugs = new Map<string, string[]>()
  const questSlugToAchievementIds = new Map<string, string[]>()

  for (const ach of catalog.achievements) {
    const achievementId = ach.achievementId?.trim()
    if (!achievementId) continue
    const questSlugs = linkedQuestSlugsForAchievement(ach, questPageIndex, catalog)
    if (questSlugs.length === 0) continue
    achievementIdToQuestSlugs.set(achievementId, questSlugs)
    for (const slug of questSlugs) {
      pushMapList(questSlugToAchievementIds, slug, achievementId)
    }
  }

  for (const [k, v] of achievementIdToQuestSlugs) {
    achievementIdToQuestSlugs.set(k, sortedUnique(v))
  }
  for (const [k, v] of questSlugToAchievementIds) {
    questSlugToAchievementIds.set(k, sortedUnique(v))
  }

  return { achievementIdToQuestSlugs, questSlugToAchievementIds }
}

const QUEST_TYPE_CATEGORY: Record<string, AchievementCategory> = {
  mwc: 'mini_world_change',
  change: 'world_change',
  task: 'world_task',
  event: 'quest',
}

/** Override heuristic category when linked quests have a confident type. */
export function categoryFromLinkedQuests(
  linkedSlugs: readonly string[],
  catalog: Pick<PublicWikiCatalog, 'quests'>,
  fallback: AchievementCategory,
): AchievementCategory {
  const bySlug = new Map(catalog.quests.map((q) => [q.slug, q]))
  for (const slug of linkedSlugs) {
    const quest = bySlug.get(slug)
    const type = quest?.type?.trim().toLowerCase()
    if (!type) continue
    const cat = QUEST_TYPE_CATEGORY[type]
    if (cat) return cat
  }
  return fallback
}

export function observerTitleForQuest(entry: QuestCatalogEntry): string {
  return decodeHtmlEntities(entry.name).trim()
}

export function observerTitleForQuestSlug(
  slug: string,
  catalog: Pick<PublicWikiCatalog, 'quests'>,
): string | null {
  const entry = catalog.quests.find((q) => q.slug === slug)
  return entry ? observerTitleForQuest(entry) : null
}
