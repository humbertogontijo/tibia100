/**
 * The catalog's entries from TibiaWiki, before any auction is counted: every trackable achievement,
 * creature, outfit and mount (plus titles and the store items that aren't tracked), and the quest
 * lines the bazaar shows. Then sorted, and indexed for the tally.
 */
import achievementsWiki from '@tibia100/data/tibia-wiki/achievements'
import bestiaryWiki from '@tibia100/data/tibia-wiki/bestiary'
import bosstiaryWiki from '@tibia100/data/tibia-wiki/bosstiary'
import mountsWiki from '@tibia100/data/tibia-wiki/mounts'
import outfitsWiki from '@tibia100/data/tibia-wiki/outfits'
import questsWiki from '@tibia100/data/tibia-wiki/quests'
import titlesWiki from '@tibia100/data/tibia-wiki/titles'
import { canBeEchoWarden } from '@tibia100/shared/completion'
import { creatureDisplayName } from '@tibia100/shared/creatureSlug'
import { STEP_MAX, type EntryBase as Base, type Metric, type SiteCatalog } from '@tibia100/shared/siteData'
import { creatureKey, isJunkEntry, questKey } from '@tibia100/tibia-bazaar/canon'
import type { DerivedAuction } from '@tibia100/tibia-bazaar/store'
import { fillVersionsById } from '../releases.ts'
import {
  ACHIEVEMENT_POINT_FIXES,
  MOUNT_ACHIEVEMENT_FIXES,
  MOUNT_ID_FIXES,
  ONE_ADDON_ONLY,
  OUTFIT_LOOK_FIXES,
  QUEST_PROOFS,
} from './fixes.ts'
import { achievementUnlocks } from './unlocks.ts'
import { howText, outfitHow, raidPlaces, titleCaseQuest, titleLookupKey, wikiPlaces, wikiText } from './wikiText.ts'

/** The entries counted per metric, in `METRICS` order. */
export type Tracked = Pick<SiteCatalog, Metric>
export type CatalogEntries = Omit<Tracked, 'quest'> & Pick<SiteCatalog, 'title' | 'storeOutfit' | 'storeMount'>

/**
 * Each entry's game version (see `releases.ts`): the wiki's, else its id neighbour's. Entries whose
 * wiki row has no `implemented` are listed in the build output (`noImplemented`).
 */
export type Versions = {
  wikiVersion: Map<Base, string | null>
  noImplemented: Set<Base>
  tag: <T extends Base>(entry: T, version: string | null | undefined, implemented: string | null | undefined) => T
}

export function versions(): Versions {
  const wikiVersion = new Map<Base, string | null>()
  const noImplemented = new Set<Base>()
  const tag = <T extends Base>(entry: T, version: string | null | undefined, implemented: string | null | undefined): T => {
    wikiVersion.set(entry, version ?? null)
    if (!implemented?.trim()) noImplemented.add(entry)
    return entry
  }
  return { wikiVersion, noImplemented, tag }
}

const placesOf = (raw: string | null | undefined) => {
  const loc = wikiPlaces(raw)
  return loc ? { loc } : {}
}
/** A creature's places, and where it shows up in raids. */
const creaturePlacesOf = (raw: string | null | undefined) => {
  const raid = raidPlaces(raw)
  return { ...placesOf(raw), ...(raid ? { raid } : {}) }
}

/** Every wiki entry the catalog lists, in wiki order, with nobody counted yet. */
export function wikiEntries({ tag }: Versions): CatalogEntries {
  const { outfitUnlock, mountUnlock } = achievementUnlocks()
  const versionsById = <W extends { implemented?: string | null }>(rows: readonly W[], id: (w: W) => unknown) => {
    const filled = fillVersionsById(rows.map((w) => ({ id: Number(id(w)) || null, version: w.implemented })))
    return new Map(rows.map((w, i) => [w, filled[i]]))
  }
  const achievementVersion = versionsById(achievementsWiki, (a) => a.achievementId)
  const bestiaryVersion = versionsById(bestiaryWiki, (b) => b.raceId)
  const bosstiaryVersion = versionsById(bosstiaryWiki, (b) => b.raceId)
  const outfitVersion = versionsById(outfitsWiki, (o) => o.male_id)
  const mountVersion = versionsById(mountsWiki, (m) => m.mount_id)
  const achievement: SiteCatalog['achievement'] = achievementsWiki
    .filter((a) => a.achievementId)
    .map((a) => tag({
      key: String(a.achievementId),
      name: a.name,
      holders: 0,
      grade: a.grade ?? null,
      points: ACHIEVEMENT_POINT_FIXES[a.name] ?? a.points ?? null,
      secret: Boolean(a.secret),
      category: a.category ?? 'misc',
      description: wikiText(a.description),
      spoiler: wikiText(a.spoiler),
    }, achievementVersion.get(a), a.implemented))
  const title: SiteCatalog['title'] = titlesWiki.map((t) => ({
    key: t.slug,
    name: t.name,
    holders: 0,
    ...(t.female ? { female: t.female } : {}),
    permanent: t.permanent,
    ...(t.description ? { description: t.description } : {}),
    ...(t.notes ? { notes: t.notes } : {}),
  }))
  const creatureEntry = <T extends { name: string; key: string }>(wikiName: string, entry: T): T & { wiki?: string } => {
    const name = creatureDisplayName(wikiName)
    return name === wikiName ? entry : { ...entry, name, wiki: wikiName }
  }
  const bestiary: SiteCatalog['bestiary'] = bestiaryWiki.map((b) => tag(creatureEntry(b.name, {
    key: creatureKey(b.name),
    name: b.name,
    holders: 0,
    ...(b.raceId ? { race: b.raceId } : {}),
    class: b.bestiaryClass ?? null,
    difficulty: b.bestiaryLevel ?? null,
    ...(b.occurrence === 'Very Rare' ? { rare: true as const } : {}),
    ...(canBeEchoWarden(b.occurrence) ? {} : { noEcho: true as const }),
    ...(b.hp != null ? { hp: b.hp } : {}),
    ...(b.exp != null ? { exp: b.exp } : {}),
    ...creaturePlacesOf(b.location),
    steps: new Array(STEP_MAX.bestiary + 1).fill(0),
  }), bestiaryVersion.get(b), b.implemented))
  const bosstiary: SiteCatalog['bosstiary'] = bosstiaryWiki.map((b) => tag(creatureEntry(b.name, {
    key: creatureKey(b.name),
    name: b.name,
    holders: 0,
    ...(b.raceId ? { race: b.raceId } : {}),
    class: b.bosstiaryClass ?? null,
    ...creaturePlacesOf(b.location),
    steps: new Array(STEP_MAX.bosstiary + 1).fill(0),
  }), bosstiaryVersion.get(b), b.implemented))
  // Store (purchasable) outfits and mounts aren't tracked: anyone can buy them, so their rarity
  // says nothing about the character.
  // (Bought with something earned in game, like Lion of War's Tibiadrome points, still counts.)
  const outfit: SiteCatalog['outfit'] = outfitsWiki
    .filter((o) => (o.male_id || o.female_id) && (o.bought !== true || o.store === false))
    .map((o) => tag({
      key: questKey(o.name),
      name: o.name,
      holders: 0,
      male: OUTFIT_LOOK_FIXES[o.name]?.male ?? (o.male_id ? Number(o.male_id) : null),
      female: OUTFIT_LOOK_FIXES[o.name]?.female ?? (o.female_id ? Number(o.female_id) : null),
      type: o.primarytype ?? null,
      ...(o.premium === false ? { free: true as const } : {}),
      ...outfitHow(o),
      addons: [0, 0, 0],
      ...outfitUnlock(o.name, o.achievement, o.primarytype),
      ...(o.has_addons === false ? { addonRule: 'none' as const } : ONE_ADDON_ONLY.has(o.name) ? { addonRule: 'one' as const } : {}),
    }, outfitVersion.get(o), o.implemented))
  const mount: SiteCatalog['mount'] = mountsWiki
    .filter((m) => (m.mount_client_ids?.length || m.mount_id || MOUNT_ID_FIXES[m.name]) && m.bought !== true)
    .map((m) => tag({
      key: String(m.mount_id ?? m.mount_client_ids[0] ?? MOUNT_ID_FIXES[m.name]![0]),
      name: m.name,
      holders: 0,
      // Corrected ids first: the sprite uses ids[0]. The key stays the wiki id (saved characters use it).
      ids: [...new Set([...(MOUNT_ID_FIXES[m.name] ?? []), ...(m.mount_client_ids ?? []), ...(m.mount_id ? [m.mount_id] : [])])],
      ...(howText(m.obtain) ? { how: howText(m.obtain) } : {}),
      ...mountUnlock(m.achievement ?? MOUNT_ACHIEVEMENT_FIXES[m.name]),
    }, mountVersion.get(m), m.implemented))

  const storeOutfit: SiteCatalog['storeOutfit'] = outfitsWiki
    .filter((o) => (o.male_id || o.female_id) && o.bought === true && o.store !== false)
    .map((o) => ({
      key: questKey(o.name),
      name: o.name,
      male: OUTFIT_LOOK_FIXES[o.name]?.male ?? (o.male_id ? Number(o.male_id) : null),
      female: OUTFIT_LOOK_FIXES[o.name]?.female ?? (o.female_id ? Number(o.female_id) : null),
      ...outfitHow(o),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const storeMount: SiteCatalog['storeMount'] = mountsWiki
    .filter((m) => (m.mount_client_ids?.length || m.mount_id) && m.bought === true)
    .map((m) => ({
      key: String(m.mount_id ?? m.mount_client_ids[0]),
      name: m.name,
      ids: [...new Set([...(m.mount_client_ids ?? []), ...(m.mount_id ? [m.mount_id] : [])])],
      ...(howText(m.obtain) ? { how: howText(m.obtain) } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  return { achievement, title, bestiary, bosstiary, outfit, mount, storeOutfit, storeMount }
}

/** A QUEST_PROOFS achievement's quest line, and how many auctions agree (see the build report). */
export type QuestProof = { quest: string; holders: number; finished: number }

/**
 * Quest lines only exist on the bazaar (the wiki lists quests, not quest lines): every line at least
 * five auctions finished, named from the wiki where a matching "<line> Quest" page exists. With the
 * static proofs (QUEST_PROOFS) by achievement id, checked against the bazaar as the tally goes.
 */
export function questLines(facts: readonly DerivedAuction[], { tag }: Versions) {
  const questCounts = new Map<string, number>()
  for (const f of facts) {
    for (const q of new Set(f.derived.quest_keys ? f.derived.quest_keys.split(' ') : [])) {
      if (!isJunkEntry(q)) questCounts.set(q, (questCounts.get(q) ?? 0) + 1)
    }
  }
  const wikiQuest = new Map(questsWiki.map((q) => [questKey(q.name), q]))
  const keepQuestSuffix = new Set(['what_a_foolish'])
  const quest: SiteCatalog['quest'] = [...questCounts.entries()]
    // `no_quest_line_finished` is the bazaar's empty-state row, not a quest line.
    .filter(([key, n]) => n >= 5 && !key.startsWith('no_'))
    .map(([key]) => {
      const wiki = wikiQuest.get(`${key}_quest`) ?? wikiQuest.get(key)
      return tag({
        key,
        name: wiki
          ? keepQuestSuffix.has(key)
            ? wiki.name
            : wiki.name.replace(/ Quest$/, '')
          : titleCaseQuest(key),
        holders: 0,
        premium: wiki?.premium ?? null,
        ...(wiki?.premium === false ? { free: true as const } : {}),
        level: wiki?.lvl != null ? String(wiki.lvl) : null,
        ...(wiki ? { wiki: wiki.name } : {}),
        ...placesOf(wiki?.location),
      }, wiki?.implemented, wiki?.implemented)
    })
  const questProof = new Map<string, QuestProof>()
  for (const [achName, questName] of QUEST_PROOFS) {
    const a = achievementsWiki.find((x) => x.name === achName)?.achievementId
    const q = quest.find((x) => x.name === questName)
    if (!a || !q) throw new Error(`QUEST_PROOFS: no achievement "${achName}" or quest line "${questName}"`)
    questProof.set(String(a), { quest: q.key, holders: 0, finished: 0 })
    ;(q.ach ??= []).push(String(a))
  }
  return { quest, questProof }
}

/** The tracked lists by metric (the same arrays). */
export const trackedLists = (t: Tracked): Record<Metric, Base[]> => ({
  achievement: t.achievement,
  bestiary: t.bestiary,
  bosstiary: t.bosstiary,
  quest: t.quest,
  outfit: t.outfit,
  mount: t.mount,
})

/** Sort the tracked lists by name: snapshots and holder files index into them in this order. */
export function sortByName(tracked: Tracked) {
  for (const list of Object.values(trackedLists(tracked))) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  }
}

/** Where auction ids, keys and names land in the (sorted) catalog lists. */
export type CatalogIndex = ReturnType<typeof indexCatalog>

export function indexCatalog(c: Tracked & Pick<SiteCatalog, 'title'>) {
  const byKey = (list: readonly Base[]) => {
    const map = new Map<string, number>()
    list.forEach((e, i) => {
      if (!map.has(e.key)) map.set(e.key, i)
    })
    return map
  }
  const outfitByLook = new Map<number, number>()
  c.outfit.forEach((o, i) => {
    if (o.male != null) outfitByLook.set(o.male, i)
    if (o.female != null) outfitByLook.set(o.female, i)
  })
  const mountById = new Map<string, number>()
  c.mount.forEach((m, i) => m.ids.forEach((id) => mountById.set(id, i)))
  const titleByName = new Map<string, number>()
  c.title.forEach((t, i) => {
    titleByName.set(titleLookupKey(t.name), i)
    if (t.female) titleByName.set(titleLookupKey(t.female), i)
  })
  return {
    achievement: byKey(c.achievement),
    bestiary: byKey(c.bestiary),
    bosstiary: byKey(c.bosstiary),
    quest: byKey(c.quest),
    outfitByLook,
    mountById,
    titleByName,
  }
}
