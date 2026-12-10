/**
 * The catalog the whole app reads: `catalog.json` (its shape is the site data contract,
 * `@tibia100/shared/siteData`) with lookup indexes, plus the labels and shares built on it.
 */
import {
  METRICS,
  isMonsterMetric,
  type AnyEntry,
  type BestiaryEntry,
  type BosstiaryEntry,
  type MonsterMetric,
  type EntryBase,
  type EntryOf,
  type ExtraList,
  type Metric,
  type SiteCatalog,
  type TitleEntry,
} from '@tibia100/shared/siteData'
import { entryWikiName, nameIndex, normalizeLookup } from '@tibia100/shared/scoreMax'
import { labels, t } from '../i18n'
import { assetUrl } from '../lib/paths'

export { METRICS, STEP_MAX, isMonsterMetric } from '@tibia100/shared/siteData'

/** What can be opened, shown and edited one entry at a time: a catalog list's entry, or a title. */
export type EntryKind = Metric | 'title'
/** A bestiary or bosstiary entry (a monster, with steps and kills). */
export const isMonsterKind = (k: EntryKind): k is MonsterMetric => k !== 'title' && isMonsterMetric(k)
export type {
  AchievementEntry,
  AnyEntry,
  BestiaryEntry,
  BosstiaryEntry,
  CharmEntry,
  MonsterMetric,
  EntryOf,
  EventEntry,
  ExtraList,
  GemModEntry,
  Metric,
  MountEntry,
  OutfitEntry,
  QuestEntry,
  QuestLineEntry,
  SiteCatalog,
  StoreMountEntry,
  StoreOutfitEntry,
  SubquestEntry,
  TitleEntry,
  UpdateDigest,
} from '@tibia100/shared/siteData'

export const METRIC_LABEL: Record<Metric, string> = labels({
  achievement: 'metric.achievement',
  bestiary: 'metric.bestiary',
  bosstiary: 'metric.bosstiary',
  quest: 'metric.quest',
  outfit: 'metric.outfit',
  mount: 'metric.mount',
})

export const METRIC_SINGULAR: Record<Metric, string> = labels({
  achievement: 'metric1.achievement',
  bestiary: 'metric1.bestiary',
  bosstiary: 'metric1.bosstiary',
  quest: 'metric1.quest',
  outfit: 'metric1.outfit',
  mount: 'metric1.mount',
})


/**
 * Step names (tibia.com's bazaar step: bestiary 0-4, bosstiary 0-3). Bestiary stages are numbered as
 * the game's Cyclopedia shows them ("1 / 3" is Stage 1); step 0 is tracked with no kills yet.
 */
export const STEP_LABEL: Record<MonsterMetric, string[]> = {
  get bestiary() {
    return [t('step.started'), t('step.stage0'), t('step.stage1'), t('step.stage2'), t('step.completed')]
  },
  get bosstiary() {
    return [t('step.killed'), t('step.prowess'), t('step.expertise'), t('step.mastery')]
  },
}

export type Catalog = SiteCatalog & {
  titleIndex: Map<string, TitleEntry>
  /** Extras by key. */
  extraIndex: { [L in ExtraList]: Map<string, SiteCatalog[L][number]> }
  index: { [M in Metric]: Map<string, EntryOf[M]> }
  /** Lowercase-alphanumeric name → key, for matching pasted names. */
  byName: { [M in Metric]: Map<string, string> }
}

export { entryWikiName, normalizeLookup }

const byKey = <T extends { key: string }>(list: T[]) => new Map(list.map((e) => [e.key, e]))

/** `catalog.json` → the app's `Catalog`: the same data with its lookup indexes. */
export function indexCatalog(raw: SiteCatalog): Catalog {
  const index = {} as Record<Metric, Map<string, AnyEntry>>
  const byName = {} as Catalog['byName']
  for (const m of METRICS) {
    const entries = raw[m] as AnyEntry[]
    index[m] = byKey(entries)
    byName[m] = nameIndex(entries)
  }
  return {
    ...raw,
    titleIndex: byKey(raw.title),
    extraIndex: {
      storeOutfit: byKey(raw.storeOutfit),
      storeMount: byKey(raw.storeMount),
      charm: byKey(raw.charm),
      gemMod: byKey(raw.gemMod),
      questLine: byKey(raw.questLine),
      subquest: byKey(raw.subquest),
    },
    index: index as Catalog['index'],
    byName,
  }
}

let pending: Promise<Catalog> | null = null

/** A monster by key: the bestiary's entry, else the bosstiary's (a key in both is the bestiary's). */
export function monsterOf(catalog: Catalog, key: string): { metric: MonsterMetric; entry: BestiaryEntry | BosstiaryEntry } | null {
  const b = catalog.index.bestiary.get(key)
  if (b) return { metric: 'bestiary', entry: b as BestiaryEntry }
  const boss = catalog.index.bosstiary.get(key)
  return boss ? { metric: 'bosstiary', entry: boss as BosstiaryEntry } : null
}

/** A monster's name, else its key. */
export const monsterName = (catalog: Catalog, key: string): string => monsterOf(catalog, key)?.entry.name ?? key

export function loadCatalog(): Promise<Catalog> {
  pending ??= (async () => {
    // Revalidate every time (a 304 when unchanged): the code is hashed per deploy but this URL isn't,
    // and the host caches it for 10 minutes, so a cached copy can predate fields the new code needs
    // (it once lacked `gid`, and exports came out without ids). Other data files are
    // versioned by `catalog.version`.
    const res = await fetch(assetUrl('data/catalog.json'), { cache: 'no-cache' })
    if (!res.ok) throw new Error(`catalog.json: HTTP ${res.status}`)
    return indexCatalog((await res.json()) as SiteCatalog)
  })()
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** The characters an entry's share is out of: those that could have it (captured since its release). */
export function entryPopulation(catalog: Catalog, metric: Metric, entry: EntryBase): number {
  return entry.pop ?? catalog.population[metric]
}

/** Share of bazaar characters holding the entry, in percent; null when unknown. */
export function holderPct(catalog: Catalog, metric: Metric, entry: EntryBase): number | null {
  if (entry.holders == null) return null
  const pop = entryPopulation(catalog, metric, entry)
  return pop > 0 ? (100 * entry.holders) / pop : null
}

/** Share of bazaar characters (percent) with the title; null when unknown. */
export function titlePct(catalog: Catalog, t: TitleEntry): number | null {
  const pop = t.pop ?? catalog.titlePopulation
  return t.holders != null && pop > 0 ? (100 * t.holders) / pop : null
}

/** Share of bazaar characters (percent) who killed the monster's Echo Warden; null when unknown. */
export function echoPct(catalog: Catalog, e: BestiaryEntry): number | null {
  const pop = e.echoPop ?? catalog.echoPopulation
  return e.echo != null && pop > 0 ? (100 * e.echo) / pop : null
}

/** Share of bazaar characters (percent) with the monster's Animus Mastery; null when unknown. */
export function animusPct(catalog: Catalog, e: BestiaryEntry): number | null {
  const pop = e.animusPop ?? catalog.animusPopulation
  return e.animus != null && pop > 0 ? (100 * e.animus) / pop : null
}


