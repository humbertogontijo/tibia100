import {
  decodeHtmlEntities,
  inferAchievementCategory,
  normalizeAchievementTitleForSlug,
  correctedAchievementPoints,
  buildAchievementQuestLinkMaps,
  categoryFromLinkedQuests,
} from '@tibia100/shared'
import { achievementSlugForStorage } from './slug'
import type {
  AchievementCatalogEntry,
  BestiaryCatalogEntry,
  BosstiaryCatalogEntry,
  ItemCatalogEntry,
  MountCatalogEntry,
  OutfitCatalogEntry,
  QuestCatalogEntry,
  PublicWikiCatalog,
  UpdateCatalogEntry,
  WikiCatalog,
} from './types'

function normCreatureName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

function strOrNull(v: unknown): string | null {
  if (v == null) return null
  const s = String(v).trim()
  return s ? s : null
}

/** TibiaWiki `implemented`; a few pages misspell it `implementation` (Landsailer). */
export function implementedOf(raw: Record<string, unknown>): string | null {
  return strOrNull(raw.implemented) ?? strOrNull(raw.implementation)
}

function parseAchievement(raw: Record<string, unknown>): AchievementCatalogEntry | null {
  if (raw.templateType !== 'Achievement') return null
  const name = normalizeAchievementTitleForSlug(String(raw.name ?? ''))
  if (!name) return null
  const gradeRaw = raw.grade
  const pointsRaw = raw.points
  const secretRaw = raw.secret
  const slug = achievementSlugForStorage(name)
  const description = strOrNull(raw.description)
  const spoiler = strOrNull(raw.spoiler)
  const relatedpages = strOrNull(raw.relatedpages)
  const category = inferAchievementCategory({
    name,
    description,
    spoiler,
    relatedpages,
  })
  const wikiPoints =
    pointsRaw != null && pointsRaw !== '' && !Number.isNaN(Number(pointsRaw))
      ? Number(pointsRaw)
      : null
  const achievementIdRaw = raw.achievementid
  const achievementId =
    achievementIdRaw != null && String(achievementIdRaw).trim() !== ''
      ? String(achievementIdRaw).trim()
      : null
  return {
    slug,
    achievementId,
    name,
    grade:
      gradeRaw != null && gradeRaw !== '' && !Number.isNaN(Number(gradeRaw))
        ? Number(gradeRaw)
        : null,
    points: correctedAchievementPoints(slug, wikiPoints),
    secret: secretRaw === 'yes' || secretRaw === true,
    description,
    spoiler,
    relatedpages,
    category,
    implemented: implementedOf(raw),
  }
}

function parseOutfit(raw: Record<string, unknown>): OutfitCatalogEntry | null {
  if (raw.templateType !== 'Outfit') return null
  const name = String(raw.name ?? '').trim()
  if (!name) return null
  const prem = raw.premium
  const bought = raw.bought
  return {
    name,
    male_id: raw.male_id != null ? String(raw.male_id) : null,
    female_id: raw.female_id != null ? String(raw.female_id) : null,
    primarytype: raw.primarytype != null ? String(raw.primarytype) : null,
    premium:
      prem === 'yes' ? true : prem === 'no' ? false : prem != null ? Boolean(prem) : null,
    achievement: raw.achievement != null ? String(raw.achievement) : null,
    // Purchasable: in the Store (`store`) or for another currency (`bought`).
    bought: bought === 'yes' || raw.store === 'yes' ? true : bought === 'no' ? false : null,
    store: raw.store === 'yes' ? true : raw.store === 'no' ? false : null,
    has_addons: raw.addons != null && String(raw.addons).trim() !== '' && !/unavailable/i.test(String(raw.addons)),
    obtain: strOrNull(raw.outfit),
    addons_obtain: strOrNull(raw.addons),
    implemented: implementedOf(raw),
  }
}

function parseQuest(raw: Record<string, unknown>): QuestCatalogEntry | null {
  if (raw.templateType !== 'Quest') return null
  const name = decodeHtmlEntities(String(raw.name ?? '').trim())
  if (!name) return null
  const prem = raw.premium
  const premStr = prem != null ? String(prem).trim().toLowerCase() : ''
  let premium: boolean | null = null
  if (premStr === 'yes' || prem === true) premium = true
  else if (premStr === 'no' || prem === false) premium = false

  return {
    slug: achievementSlugForStorage(name),
    name,
    premium,
    lvl: strOrNull(raw.lvl),
    lvlrec: strOrNull(raw.lvlrec),
    location: strOrNull(raw.location),
    legend: strOrNull(raw.legend),
    reward: strOrNull(raw.reward),
    type: strOrNull(raw.type),
    aka: strOrNull(raw.aka),
    implemented: implementedOf(raw),
    time: strOrNull(raw.time),
    timealloc: strOrNull(raw.timealloc),
  }
}

function parseItem(raw: Record<string, unknown>): ItemCatalogEntry | null {
  if (raw.templateType !== 'Object') return null
  const name = String(raw.name ?? '').trim()
  if (!name) return null
  const ucRaw = raw.upgradeclass
  let upgradeclass: number | null = null
  if (ucRaw != null && String(ucRaw).trim() !== '') {
    const n = Number(ucRaw)
    if (!Number.isNaN(n)) upgradeclass = n
  }

  const itemidRaw = raw.itemid
  let itemid: string | null = null
  if (Array.isArray(itemidRaw) && itemidRaw.length > 0) {
    itemid = String(itemidRaw[0]).trim() || null
  } else if (itemidRaw != null && String(itemidRaw).trim() !== '') {
    itemid = String(itemidRaw).trim()
  }
  if (!itemid) return null

  const lrRaw = raw.levelrequired
  let levelrequired: number | null = null
  if (lrRaw != null && String(lrRaw).trim() !== '') {
    const m = String(lrRaw).match(/\d+/)
    if (m) {
      const n = Number(m[0])
      if (Number.isFinite(n)) levelrequired = n
    }
  }

  return {
    slug: achievementSlugForStorage(name),
    name,
    actualname: strOrNull(raw.actualname),
    upgradeclass,
    itemid,
    levelrequired,
    primarytype: strOrNull(raw.primarytype),
    objectclass: strOrNull(raw.objectclass),
    slot: strOrNull(raw.slot),
  }
}

function parseMount(raw: Record<string, unknown>): MountCatalogEntry | null {
  if (raw.templateType !== 'Mount') return null
  const name = String(raw.name ?? '').trim()
  if (!name) return null
  const speedRaw = raw.speed
  let speed: number | null = null
  if (speedRaw != null && speedRaw !== '') {
    const n = Number(speedRaw)
    speed = Number.isNaN(n) ? null : n
  }
  const bought = raw.bought
  const mountIdRaw =
    raw.mount_id != null && String(raw.mount_id).trim() !== ''
      ? String(raw.mount_id).trim()
      : ''
  const mount_client_ids = mountIdRaw
    ? mountIdRaw.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
    : []
  const mount_id = mount_client_ids.length > 0 ? mount_client_ids[0]! : null
  return {
    slug: achievementSlugForStorage(name),
    name,
    mount_id,
    mount_client_ids,
    speed,
    achievement:
      raw.achievement != null && String(raw.achievement).trim() !== ''
        ? String(raw.achievement).trim()
        : null,
    bought: bought === 'yes' ? true : bought === 'no' ? false : null,
    obtain: strOrNull(raw.taming_method) ?? strOrNull(raw.notes),
    implemented: implementedOf(raw),
  }
}

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
]

/** TibiaWiki update dates: `November 30, 2026`, `May 14, 2024 17:45`, `January 27, 2026, 16:00`. */
export function parseWikiDate(raw: unknown): string | null {
  const m = /^\s*([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(String(raw ?? ''))
  if (!m) return null
  const month = MONTHS.indexOf(m[1]!.toLowerCase())
  if (month < 0) return null
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2]!.padStart(2, '0')}`
}

/** One build from an `Update` page (`Updates/15.40.bc14e9`); the version without a `(2)` suffix. */
export function parseUpdate(raw: Record<string, unknown>): UpdateCatalogEntry | null {
  if (raw.templateType !== 'Update') return null
  const version = strOrNull(raw.implemented)?.replace(/\s*\(\d+\)$/, '')
  const date = parseWikiDate(raw.date)
  if (!version || !date) return null
  const name = strOrNull(String(raw.name ?? '').replace(/<[^>]+>/g, ''))
  return name ? { version, date, name } : { version, date }
}

function dedupeBySlug<T extends { slug: string }>(rows: T[], getSlug: (r: T) => string): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const r of rows) {
    const s = getSlug(r)
    if (seen.has(s)) continue
    seen.add(s)
    out.push(r)
  }
  return out
}

function dedupeItemsByClientId(rows: ItemCatalogEntry[]): ItemCatalogEntry[] {
  const seen = new Set<string>()
  const out: ItemCatalogEntry[] = []
  for (const row of rows) {
    const id = row.itemid?.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(row)
  }
  return out
}

function isBestiaryRow(o: unknown): o is BestiaryCatalogEntry {
  if (!o || typeof o !== 'object') return false
  const r = o as Record<string, unknown>
  return typeof r.slug === 'string' && typeof r.name === 'string'
}

function isBosstiaryRow(o: unknown): o is BosstiaryCatalogEntry {
  if (!o || typeof o !== 'object') return false
  const r = o as Record<string, unknown>
  return typeof r.slug === 'string' && typeof r.name === 'string'
}

/** Raw default-export payloads from `generated/v1` modules (arrays of wiki rows). */
export type WikiCatalogSourceSlices = {
  achievements: unknown
  bestiary: unknown
  bosstiary: unknown
  outfits: unknown
  mounts: unknown
  /** Pickupable `Object` rows with a client `itemid` (TibiaWiki `/api/items?expand=true`). */
  items: unknown
  quests: unknown
  /** `Update` pages (one per game build), for when each version went live. */
  updates: unknown
}

/**
 * Builds the in-memory catalog from split source slices (e.g. generated module defaults).
 */
export function buildWikiCatalog(sources: WikiCatalogSourceSlices): WikiCatalog {
  const {
    achievements: achievementsRaw,
    bestiary: bestiaryRaw,
    bosstiary: bosstiaryRaw,
    outfits: outfitsRaw,
    mounts: mountsRaw,
    items: itemsRaw,
    quests: questsRaw,
    updates: updatesRaw,
  } = sources
  if (!Array.isArray(achievementsRaw)) throw new Error('achievements must be an array')
  if (!Array.isArray(bestiaryRaw)) throw new Error('bestiary must be an array')
  if (!Array.isArray(bosstiaryRaw)) throw new Error('bosstiary must be an array')
  if (!Array.isArray(outfitsRaw)) throw new Error('outfits must be an array')
  if (!Array.isArray(mountsRaw)) throw new Error('mounts must be an array')
  if (!Array.isArray(itemsRaw)) throw new Error('items must be an array')
  if (!Array.isArray(questsRaw)) throw new Error('quests must be an array')
  if (!Array.isArray(updatesRaw)) throw new Error('updates must be an array')

  const achievements: AchievementCatalogEntry[] = []
  for (const row of achievementsRaw) {
    if (!row || typeof row !== 'object') continue
    const a = parseAchievement(row as Record<string, unknown>)
    if (a) achievements.push(a)
  }
  achievements.sort((x, y) => x.name.localeCompare(y.name))

  const bestiaryScratch: BestiaryCatalogEntry[] = []
  for (const row of bestiaryRaw) {
    if (!isBestiaryRow(row)) continue
    bestiaryScratch.push(row)
  }
  const bestiary = dedupeBySlug(bestiaryScratch, (r) => r.slug).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  const bosstiaryScratch: BosstiaryCatalogEntry[] = []
  for (const row of bosstiaryRaw) {
    if (!isBosstiaryRow(row)) continue
    bosstiaryScratch.push(row)
  }
  const bosstiary = dedupeBySlug(bosstiaryScratch, (r) => r.slug).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  const outfits: OutfitCatalogEntry[] = []
  for (const row of outfitsRaw) {
    if (!row || typeof row !== 'object') continue
    const o = parseOutfit(row as Record<string, unknown>)
    if (o) outfits.push(o)
  }
  outfits.sort((a, b) => a.name.localeCompare(b.name))

  const mountsScratch: MountCatalogEntry[] = []
  for (const row of mountsRaw) {
    if (!row || typeof row !== 'object') continue
    const m = parseMount(row as Record<string, unknown>)
    if (m) mountsScratch.push(m)
  }
  const mounts = dedupeBySlug(mountsScratch, (r) => r.slug).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  const itemsScratch: ItemCatalogEntry[] = []
  for (const row of itemsRaw) {
    if (!row || typeof row !== 'object') continue
    const it = parseItem(row as Record<string, unknown>)
    if (it) itemsScratch.push(it)
  }
  const items = dedupeItemsByClientId(itemsScratch).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  const questsScratch: QuestCatalogEntry[] = []
  for (const row of questsRaw) {
    if (!row || typeof row !== 'object') continue
    const q = parseQuest(row as Record<string, unknown>)
    if (q) questsScratch.push(q)
  }
  const quests = dedupeBySlug(questsScratch, (r) => r.slug).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  // One row per build (a build can have several pages): its earliest day and any name, oldest first.
  const byBuild = new Map<string, UpdateCatalogEntry>()
  for (const row of updatesRaw) {
    if (!row || typeof row !== 'object') continue
    const u = parseUpdate(row as Record<string, unknown>)
    if (!u) continue
    const prev = byBuild.get(u.version)
    byBuild.set(u.version, {
      version: u.version,
      date: prev && prev.date < u.date ? prev.date : u.date,
      ...((prev?.name ?? u.name) ? { name: prev?.name ?? u.name } : {}),
    })
  }
  const updates: UpdateCatalogEntry[] = [...byBuild.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.version.localeCompare(b.version),
  )

  const questLinkMaps = buildAchievementQuestLinkMaps({ achievements, quests })
  for (const ach of achievements) {
    const id = ach.achievementId?.trim()
    if (!id) continue
    const linked = questLinkMaps.achievementIdToQuestSlugs.get(id)
    if (!linked?.length) continue
    ach.category = categoryFromLinkedQuests(linked, { quests }, ach.category)
  }

  const achievementBySlug = new Map<string, AchievementCatalogEntry>()
  for (const a of achievements) achievementBySlug.set(a.slug, a)

  const bestiaryByName = new Map<string, BestiaryCatalogEntry>()
  for (const b of bestiary) bestiaryByName.set(normCreatureName(b.name), b)

  const bosstiaryByName = new Map<string, BosstiaryCatalogEntry>()
  for (const b of bosstiary) bosstiaryByName.set(normCreatureName(b.name), b)

  const mountBySlug = new Map<string, MountCatalogEntry>()
  for (const m of mounts) mountBySlug.set(m.slug, m)

  const itemBySlug = new Map<string, ItemCatalogEntry>()
  for (const it of items) itemBySlug.set(it.slug, it)

  const questBySlug = new Map<string, QuestCatalogEntry>()
  for (const q of quests) questBySlug.set(q.slug, q)

  return {
    achievements,
    bestiary,
    bosstiary,
    outfits,
    mounts,
    items,
    quests,
    updates,
    achievementBySlug,
    bestiaryByName,
    bosstiaryByName,
    mountBySlug,
    itemBySlug,
    questBySlug,
  }
}

export function toPublicCatalog(c: WikiCatalog): PublicWikiCatalog {
  const achievementBySlug: Record<string, AchievementCatalogEntry> = {}
  const achievementById: Record<string, AchievementCatalogEntry> = {}
  for (const a of c.achievements) {
    achievementBySlug[a.slug] = a
    if (a.achievementId) achievementById[a.achievementId] = a
  }
  return {
    achievements: [...c.achievements],
    achievementBySlug,
    achievementById,
    bestiary: [...c.bestiary],
    bosstiary: [...c.bosstiary],
    outfits: [...c.outfits],
    mounts: [...c.mounts],
    items: [...c.items],
    quests: [...c.quests],
    updates: [...c.updates],
  }
}
