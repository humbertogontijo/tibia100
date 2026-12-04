import { assetUrl } from './baseUrl'

export type WikiAchievement = {
  slug: string
  achievementId: string | null
  name: string
  grade: number | null
  points: number | null
  category: string
}

export type WikiNamedSlug = { slug: string; name: string }

export type WikiOutfit = {
  name: string
  male_id: string | null
  female_id: string | null
}

export type WikiMount = {
  slug: string
  name: string
  mount_id: string | null
  mount_client_ids: string[]
}

export type WikiQuest = WikiNamedSlug & {
  premium: boolean | null
  lvl: string | null
}

export type WikiCatalogLite = {
  achievements: WikiAchievement[]
  achievementBySlug?: Record<string, WikiAchievement>
  achievementById?: Record<string, WikiAchievement>
  bestiary: WikiNamedSlug[]
  bosstiary: WikiNamedSlug[]
  quests: WikiQuest[]
  outfits: WikiOutfit[]
  mounts: WikiMount[]
}

export type WikiIndexes = {
  catalog: WikiCatalogLite
  achievementBySlug: Map<string, WikiAchievement>
  achievementById: Map<string, WikiAchievement>
  bestiaryBySlug: Map<string, WikiNamedSlug>
  bosstiaryBySlug: Map<string, WikiNamedSlug>
  questBySlug: Map<string, WikiQuest>
  outfitBySlug: Map<string, WikiOutfit>
  mountById: Map<string, WikiMount>
}

const WIKI_URL = assetUrl('data/wiki/catalog-lite.json')

let cached: WikiIndexes | null = null

export async function loadWikiCatalog(): Promise<WikiIndexes> {
  if (cached) return cached
  const res = await fetch(WIKI_URL)
  if (!res.ok) throw new Error(`Failed to load wiki catalog (${res.status})`)
  const catalog = (await res.json()) as WikiCatalogLite
  cached = buildWikiIndexes(catalog)
  return cached
}

export function buildWikiIndexes(catalog: WikiCatalogLite): WikiIndexes {
  const achievementBySlug = new Map<string, WikiAchievement>()
  const achievementById = new Map<string, WikiAchievement>()
  for (const a of catalog.achievements) {
    achievementBySlug.set(a.slug, a)
    if (a.achievementId) achievementById.set(a.achievementId, a)
  }
  if (catalog.achievementBySlug) {
    for (const [k, v] of Object.entries(catalog.achievementBySlug)) {
      achievementBySlug.set(k, v)
      if (v.achievementId) achievementById.set(v.achievementId, v)
    }
  }
  if (catalog.achievementById) {
    for (const [k, v] of Object.entries(catalog.achievementById)) {
      achievementById.set(k, v)
    }
  }

  const bestiaryBySlug = new Map(catalog.bestiary.map((b) => [b.slug, b]))
  const bosstiaryBySlug = new Map(catalog.bosstiary.map((b) => [b.slug, b]))
  const questBySlug = new Map(catalog.quests.map((q) => [q.slug, q]))

  const outfitBySlug = new Map<string, WikiOutfit>()
  for (const o of catalog.outfits) {
    outfitBySlug.set(slugifyName(o.name), o)
  }

  const mountById = new Map<string, WikiMount>()
  for (const m of catalog.mounts) {
    mountById.set(m.slug, m)
    for (const id of m.mount_client_ids) mountById.set(id, m)
    if (m.mount_id) mountById.set(m.mount_id, m)
  }

  return {
    catalog,
    achievementBySlug,
    achievementById,
    bestiaryBySlug,
    bosstiaryBySlug,
    questBySlug,
    outfitBySlug,
    mountById,
  }
}

export function slugifyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
}

export function lookupAchievementName(wiki: WikiIndexes, achievementId: string): string {
  const hit = wiki.achievementById.get(achievementId)
  if (hit) return hit.name
  const bySlug = wiki.achievementBySlug.get(achievementId)
  if (bySlug) return bySlug.name
  return achievementId
}

export function lookupBestiaryName(wiki: WikiIndexes, slug: string): string {
  return wiki.bestiaryBySlug.get(slug)?.name ?? slug
}

export function lookupBosstiaryName(wiki: WikiIndexes, slug: string): string {
  return wiki.bosstiaryBySlug.get(slug)?.name ?? slug
}

export function lookupQuestName(wiki: WikiIndexes, slug: string): string {
  return wiki.questBySlug.get(slug)?.name ?? slug
}

export function lookupOutfitName(wiki: WikiIndexes, slug: string): string {
  return wiki.outfitBySlug.get(slug)?.name ?? slug
}

export function lookupMountName(wiki: WikiIndexes, mountId: string): string {
  return wiki.mountById.get(mountId)?.name ?? mountId
}