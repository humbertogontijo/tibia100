/**
 * The one way to browse and edit a category: the full catalog as a searchable checklist, with
 * rarity on every row and each entry's picture in a slot big enough for outfits and mounts. Used by the character page
 * (editable), shared characters (read-only) and Explore (no character). Bestiary rows also carry
 * the creature's Echo Warden and Animus Mastery, as the Cyclopedia shows them on its entry.
 */
import { MapLink, PlaceMapLink } from './map/MapDialog'
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import {
  holderPct,
  isCreatureMetric,
  METRIC_LABEL,
  STEP_LABEL,
  STEP_MAX,
  METRIC_SINGULAR,
  type AchievementEntry,
  type AnyEntry,
  type BestiaryEntry,
  type BosstiaryEntry,
  type Catalog,
  type Metric,
  type OutfitEntry,
  type QuestEntry,
} from '../data/catalog'
import { addedAt, type Character, type Sex } from '../data/characters'
import { byRarity, outfitComplete, outfitFullPct } from '../lib/insights'
import { byDone, byGrade, gameOrder, ordinal } from '../lib/gameOrder'
import { useCountResets, useSortPref } from '../data/prefs'
import {
  achievementPlan,
  bestiaryPlan,
  bossPlan,
  byValue,
  groupByArea,
  type AreaGroup,
  mountPlan,
  outfitPlan,
  questPlan,
  type PlanItem,
} from '../lib/planner'
import { blockedAchievements, outfitExclusions, type OutfitBlock } from '../lib/questChoices'
import { BOSS_CLASSES, creatureEchoPoints, type BossClass } from '@tibia100/shared/completion'
import { killThresholds } from '../data/characterFile'
import { CREATURE_ELEMENTS, useCreatureStats, type CreatureElement, type CreatureStatsMap } from '../data/creatures'
import { tierOf, type Tier } from '../lib/rarity'
import { EntryDetailsDialog } from './EntryDetails'
import { Segmented } from './ui'
import { formatHours } from './Planner'
import { FilterCheck, FilterSelect, ListFilters, RarityFilter, SortControl } from './ListControls'
import { fmt, fmtDate, labels, t, useLang } from '../i18n'

import { EntryRow, type ExtraField, type Row } from './CategoryRow'

type Ownership = 'all' | 'owned' | 'missing'
type View = 'creatures' | 'areas'
const VIEWS: View[] = ['creatures', 'areas']
/** The sorts that make sense for hunting areas (see `areaOrder`). */
const AREA_SORTS = ['quick', 'value', 'points', 'name'] as const

/** Hunting areas in `sort`'s order: what's left per hour, most left, shortest trip, or by name.
 * Places with nothing left go after the rest, by name. */
function areaOrder(sort: Sort): (a: AreaGroup<Row>, b: AreaGroup<Row>) => number {
  const byPlace = (a: AreaGroup<Row>, b: AreaGroup<Row>) => a.place.localeCompare(b.place)
  if (sort === 'name') return byPlace
  return (a, b) => {
    if ((a.hours == null) !== (b.hours == null)) return a.hours == null ? 1 : -1
    if (a.hours == null || b.hours == null) return byPlace(a, b)
    const d =
      sort === 'points' ? b.gain - a.gain : sort === 'quick' ? a.hours - b.hours : b.gain / b.hours - a.gain / a.hours
    return d || byPlace(a, b)
  }
}

/**
 * Whether a row is under "mine". Bestiary and bosstiary: only what's done (completed / mastered),
 * so "mine" and "missing" split the list. Elsewhere anything held (outfits missing addons are both).
 */
function isMine(metric: Metric, r: Row): boolean {
  return isCreatureMetric(metric) ? r.complete : r.owned
}
type Sort =
  | 'value' | 'points' | 'quick' | 'game' | 'rarest' | 'common' | 'name' | 'recent' | 'grade' | 'doneFirst' | 'doneLast'
  | 'killsLeft' | 'exp' | 'ratio'

/**
 * The sorts a category offers. With a character, first what's worth doing next (the plan: points
 * per hour of hunting, or how common it is), then the game's own order (see `gameOrder`), rarity
 * and name.
 */
function sortsFor(metric: Metric, withCharacter: boolean): Sort[] {
  const plan: Sort[] = !withCharacter
    ? []
    : isCreatureMetric(metric)
      ? ['value', 'points', 'quick']
      : metric === 'achievement'
        ? ['value', 'points']
        : ['value', 'points']
  const out: Sort[] = [...plan, ...(withCharacter && isCreatureMetric(metric) ? (['killsLeft'] as Sort[]) : [])]
  out.push('game', 'rarest', 'common', 'name')
  if (metric === 'bestiary') out.push('exp', 'ratio')
  if (metric === 'achievement') out.push('grade')
  if (withCharacter && metric === 'quest') out.push('doneFirst', 'doneLast')
  if (withCharacter) out.push('recent')
  return out
}

const SORT_LABEL: Record<Exclude<Sort, 'value'>, string> = labels({
  points: 'planner.mostPoints',
  quick: 'planner.quickest',
  game: 'filter.game',
  rarest: 'filter.rarest',
  common: 'filter.common',
  name: 'filter.az',
  recent: 'cat.recent',
  grade: 'filter.grade',
  doneFirst: 'filter.doneFirst',
  doneLast: 'filter.doneLast',
  killsLeft: 'filter.killsLeft',
  exp: 'filter.exp',
  ratio: 'filter.ratio',
})

/** Categories whose entries give points (charm, boss, achievement points): a prize to sort by. */
const hasPoints = (metric: Metric) => isCreatureMetric(metric) || metric === 'achievement'

/**
 * The sorts shown as buttons, the same four in every category: difficulty (the default: it tells
 * every row apart, where value or prize can be the same for all of them), value, prize and the
 * game's own order, each reversible. Difficulty is the length of the hunt for creatures and bosses
 * and how common the entry is elsewhere. Quests, outfits and mounts give no points: there the
 * prize is how rare the entry is. Without a character there is nothing to plan: rarity, the game's
 * order and the name.
 */
function primarySorts(metric: Metric, withCharacter: boolean): Sort[] {
  if (!withCharacter) return ['rarest', 'game', 'name']
  return [isCreatureMetric(metric) ? 'quick' : 'common', 'value', 'points', 'game']
}

function sortLabel(s: Sort, withCharacter = true): string {
  if (s === 'value') return t('sort.value')
  if (withCharacter && s === 'points') return t('sort.prize')
  if (withCharacter && (s === 'quick' || s === 'common')) return t('sort.difficulty')
  if (!withCharacter && s === 'rarest') return t('sort.rarity')
  return SORT_LABEL[s]
}

/** Sorts that start from the highest (the rest start from the lowest, or the first). */
const DESC_SORTS: Sort[] = ['value', 'points', 'recent', 'exp', 'ratio', 'grade']

/** The direction a sort has before it is reversed. */
function naturalDir(s: Sort, withCharacter: boolean): 'asc' | 'desc' {
  return DESC_SORTS.includes(s) || (s === 'common' && !withCharacter) ? 'desc' : 'asc'
}

/** What's still worth doing for each entry (see the `…Plan` functions), by key. */
function planOf(catalog: Catalog, metric: Metric, c: Character, resets: boolean): Map<string, PlanItem> {
  const list =
    metric === 'bestiary'
      ? bestiaryPlan(catalog, c)
      : metric === 'bosstiary'
        ? bossPlan(catalog, c)
        : metric === 'achievement'
          ? achievementPlan(catalog, c, resets)
          : metric === 'quest'
            ? questPlan(catalog, c)
            : metric === 'outfit'
              ? outfitPlan(catalog, c)
              : mountPlan(catalog, c)
  return new Map(list.map((i) => [i.key, i]))
}

/** The planner's orders: hunting by points per hour, the rest by how common (likely easy). */
function planCompare(sort: Sort, metric: Metric): (a: PlanItem, b: PlanItem) => number {
  if (isCreatureMetric(metric)) {
    if (sort === 'points') return (a, b) => b.gain - a.gain || byValue(a, b)
    if (sort === 'quick') return (a, b) => (a.hours ?? 1e9) - (b.hours ?? 1e9) || byValue(a, b)
    return byValue
  }
  // No points to win (quests, outfits, mounts): the prize is how rare it is, nobody-has-it first.
  if (sort === 'points' && !hasPoints(metric)) return (a, b) => (a.pct ?? -1) - (b.pct ?? -1) || b.gain - a.gain
  if (sort === 'points') return (a, b) => b.gain - a.gain || (b.pct ?? 0) - (a.pct ?? 0)
  return (a, b) => (b.pct ?? -1) * b.gain - (a.pct ?? -1) * a.gain || b.gain - a.gain
}

const SORT_HELP: Partial<Record<Metric, string>> = labels({
  achievement: 'sectionHelp.achievement',
  quest: 'sectionHelp.quest',
  outfit: 'sectionHelp.outfit',
  mount: 'sectionHelp.mount',
})

const PAGE = 120

const addedFmt = (d: number) => fmtDate(d, { month: 'short', day: 'numeric', year: 'numeric' })

const ACH_CATEGORY_LABEL: Record<string, string> = labels({
  quest: 'achCat.quest',
  misc: 'achCat.misc',
  bestiary: 'achCat.bestiary',
  outfits: 'achCat.outfits',
  mounts: 'achCat.mounts',
  hive: 'achCat.hive',
  world_change: 'achCat.world_change',
  mini_world_change: 'achCat.mini_world_change',
  bigfoots_burden: 'achCat.bigfoots_burden',
  raid: 'achCat.raid',
  world_task: 'achCat.world_task',
  cyclopedia_map: 'achCat.cyclopedia_map',
  paw_and_fur: 'achCat.paw_and_fur',
  weapon_proficiency: 'achCat.weapon_proficiency',
  umbral: 'achCat.umbral',
})

function facetOf(metric: Metric, e: AnyEntry): string | null {
  switch (metric) {
    case 'achievement':
      return ACH_CATEGORY_LABEL[(e as AchievementEntry).category] ?? t('achCat.misc')
    case 'bestiary':
      return (e as BestiaryEntry).class
    case 'bosstiary':
      return (e as BosstiaryEntry).class
    case 'outfit':
      return (e as OutfitEntry).type
    default:
      return null
  }
}

const FACET_LABEL: Record<Metric, string> = labels({
  achievement: 'facet.category',
  bestiary: 'facet.class',
  bosstiary: 'facet.class',
  quest: 'facet.type',
  outfit: 'facet.type',
  mount: 'facet.type',
})

/** Bestiary filter on the Echo Warden / Animus Mastery ('' any). */
type ExtraFilter = '' | 'echoMissing' | 'echoHave' | 'animusMissing' | 'animusHave'

/** Where a row stands: finished, started (owned without every addon or step, kills
 * recorded, marked in progress), or untouched. */
type Status = 'done' | 'progress' | 'none'
const STATUSES: Status[] = ['done', 'progress', 'none']

export function statusOf(r: Row): Status {
  if (r.complete) return 'done'
  if (r.owned || (r.kills ?? 0) > 0 || r.active) return 'progress'
  return 'none'
}

/** Free account (the entry's `free` flag) or Premium. */
type Account = 'free' | 'premium'
/** Outfits and mounts: the regular ones (what the score counts), the store's, or those the player
 * marked out of reach. */
type Origin = 'regular' | 'store' | 'unobtainable'
/** Quests: in the game's quest log or not. */
type LogFilter = 'log' | 'nolog'

function extraMatches(r: Row, f: ExtraFilter): boolean {
  switch (f) {
    case 'echoMissing':
      return r.echo === false
    case 'echoHave':
      return r.echo === true
    case 'animusMissing':
      return r.animus === false
    case 'animusHave':
      return r.animus === true
    default:
      return true
  }
}

/** What a character holds in one category, gathered once for building its rows. */
export type RowContext = {
  metric: Metric
  character?: Character
  owned: Map<string, number>
  extras: { echo: Set<string>; animus: Set<string> } | null
  active: Set<string> | null
  unreachable: Set<string> | null
  /** Outfits on the other side of a quest choice the character took. */
  otherSide: Map<string, OutfitBlock> | null
}

export function rowContext(metric: Metric, character?: Character): RowContext {
  let owned = new Map<string, number>()
  if (character) {
    if (metric === 'outfit') owned = new Map(Object.entries(character.outfit))
    else if (isCreatureMetric(metric)) {
      const steps = character.steps?.[metric] ?? {}
      owned = new Map(character[metric].map((k) => [k, steps[k] ?? -1]))
    } else owned = new Map(character[metric].map((k) => [k, 0]))
  }
  return {
    metric,
    character,
    owned,
    extras:
      character && metric === 'bestiary'
        ? { echo: new Set(character.echo ?? []), animus: new Set(character.animus ?? []) }
        : null,
    active: character && metric === 'quest' ? new Set(character.questActive ?? []) : null,
    unreachable: character && metric === 'outfit' ? new Set(character.unobtainable ?? []) : null,
    otherSide: null,
  }
}

/** One entry's row: its rarity and, with a character, where they stand on it. */
export function buildRow(catalog: Catalog, metric: Metric, entry: AnyEntry, ctx: RowContext): Row {
  const { character, owned, extras, active, unreachable, otherSide } = ctx
  const has = owned.has(entry.key)
  const addons = owned.get(entry.key)
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const pct = outfit ? outfitFullPct(catalog, outfit) : holderPct(catalog, metric, entry)
  if (isCreatureMetric(metric)) {
    const step = has && addons! >= 0 ? addons : undefined
    const row: Row = {
      entry,
      pct,
      owned: has,
      complete: step === STEP_MAX[metric],
      step,
    }
    if (character) {
      const kills = character.kills?.[metric]?.[entry.key]
      if (kills != null) row.kills = kills
      const th = killThresholds(catalog, metric, entry.key)
      if (th && !row.complete) row.left = Math.max(0, th[2] - (kills ?? 0))
    }
    if (extras) {
      // Creatures without a known difficulty have no Echo Warden bonus to show.
      if (creatureEchoPoints(entry as BestiaryEntry) > 0) row.echo = extras.echo.has(entry.key)
      row.animus = extras.animus.has(entry.key)
    }
    return row
  }
  const complete = has && (!outfit || outfitComplete(outfit, addons))
  const row: Row = { entry, pct, owned: has, complete, addons }
  if (active && !has) row.active = active.has(entry.key)
  if (unreachable && !complete) row.unobtainable = unreachable.has(entry.key)
  const side = otherSide?.get(entry.key)
  if (side) row.otherSide = side.taken
  if (character && metric === 'quest') {
    row.questLog = true
    const note = character.notes?.[`quest:${entry.key}`]
    if (note) row.note = note
  }
  return row
}

export function CategoryPanel({
  catalog,
  metric,
  character,
  editable = false,
  onToggle,
  onOutfit,
  onStep,
  onExtra,
  onKills,
  onNote,
  actions,
  explore = false,
  scoreGain,
  store,
}: {
  catalog: Catalog
  metric: Metric
  character?: Character
  editable?: boolean
  onToggle?: (key: string, on: boolean) => void
  onOutfit?: (key: string, addons: number | null) => void
  onStep?: (key: string, step: number | null) => void
  /** Bestiary: tick a creature's Echo Warden or Animus Mastery. Quests: mark one in progress. */
  onExtra?: (key: string, field: ExtraField, on: boolean) => void
  /** Bestiary / bosstiary: set the kill count (null clears it). */
  onKills?: (key: string, kills: number | null) => void
  /** Quests: tick a quest log mission, or set the quest's note. */
  onNote?: (key: string, note: string) => void
  actions?: ReactNode
  explore?: boolean
  /** What finishing one entry here adds to the character's score, in percent points (unset when
   * the category is left out of the score). */
  scoreGain?: number
  /** Outfits and mounts: the store's list. `render(true)` lists every item (the Store origin);
   * `render(false)` the ones the character has, under the list when no origin is picked. */
  store?: { render: (all: boolean) => ReactNode; count: number }
}) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  // A character's page opens on what's left, best first.
  const planning = Boolean(character) && !explore
  const [ownership, setOwnership] = useState<Ownership>(planning ? 'missing' : 'all')
  // The button sorts first, then the rest (the "More" dropdown).
  const primary = primarySorts(metric, planning)
  const sorts = [...primary, ...sortsFor(metric, planning).filter((s) => !primary.includes(s))]
  const [sort, setSort] = useSortPref<Sort>(
    `${planning ? 'char' : 'all'}.${metric}`,
    sorts,
    planning ? primary[0]! : 'rarest',
  )
  // Bestiary with a character: the creatures, or where to hunt them (grouped by hunting area).
  const [view, setView] = useSortPref<View>('char.bestiary.view', VIEWS, 'creatures')
  const areaView = planning && metric === 'bestiary' && view === 'areas'
  const [areaSort, setAreaSort] = useSortPref<Sort>('char.bestiary.areas', AREA_SORTS, 'quick')
  // The creatures' order (inside each area too, in the areas view).
  const listSort = areaView ? areaSort : sort
  // The ASC / DESC button: the order upside down, until another sort is picked.
  const [flipped, setFlipped] = useState(false)
  const flip = (d: 'asc' | 'desc'): 'asc' | 'desc' => (flipped ? (d === 'asc' ? 'desc' : 'asc') : d)
  const [resets, setResets] = useCountResets()
  const [facet, setFacet] = useState<string | null>(null)
  const [tier, setTier] = useState<Tier | null>(null)
  /** Bestiary / bosstiary: '' any, 'none' not started, 'unknown', or a step number. */
  const [stepFilter, setStepFilter] = useState('')
  const [extraFilter, setExtraFilter] = useState<ExtraFilter>('')
  const [status, setStatus] = useState<Status | ''>('')
  const [account, setAccount] = useState<Account | ''>('')
  const [origin, setOrigin] = useState<Origin | ''>('')
  const [logFilter, setLogFilter] = useState<LogFilter | ''>('')
  /** Creatures: weak to an element (takes over 100%), and dropping an item (name contains). */
  const [weak, setWeak] = useState<CreatureElement | ''>('')
  const [drops, setDrops] = useState('')
  const deferredDrops = useDeferredValue(drops)
  // Combat numbers and loot load only once a filter needs them.
  const stats = useCreatureStats(isCreatureMetric(metric) && (weak !== '' || drops.trim() !== ''))
  const [limit, setLimit] = useState(PAGE)
  const [opened, setOpened] = useState<AnyEntry | null>(null)
  // Clicking an entry always opens its details; in edit mode the checkbox marks it.
  const onOpen = (entry: AnyEntry) => setOpened(entry)
  const lang = useLang()

  const ctx = useMemo(() => {
    const c = rowContext(metric, character)
    if (character && metric === 'outfit') c.otherSide = outfitExclusions(catalog, character).blocked
    return c
  }, [catalog, metric, character])
  const rows: Row[] = useMemo(
    () => (catalog[metric] as AnyEntry[]).map((entry) => buildRow(catalog, metric, entry, ctx)),
    [catalog, metric, ctx],
  )

  const plan = useMemo(
    () => (character && planning ? planOf(catalog, metric, character, resets) : new Map<string, PlanItem>()),
    [catalog, metric, character, planning, resets],
  )
  // Achievements on quest sides the character didn't take (only reachable with a costly reset).
  const blocked = useMemo(
    () => (character && metric === 'achievement' ? blockedAchievements(catalog, character.achievement) : new Map()),
    [catalog, metric, character],
  )

  const facets = useMemo(() => {
    const counts = new Map<string, number>()
    for (const r of rows) {
      const f = facetOf(metric, r.entry)
      if (f) counts.set(f, (counts.get(f) ?? 0) + 1)
    }
    // Bestiary classes and bosstiary categories in the Cyclopedia's order (classes alphabetical;
    // Bane, Archfoe, Nemesis); the rest, the biggest first.
    const order =
      metric === 'bosstiary'
        ? (a: [string, number], b: [string, number]) => BOSS_CLASSES.indexOf(a[0] as BossClass) - BOSS_CLASSES.indexOf(b[0] as BossClass)
        : metric === 'bestiary'
          ? (a: [string, number], b: [string, number]) => ordinal(a[0], b[0])
          : (a: [string, number], b: [string, number]) => b[1] - a[1]
    return [...counts.entries()].sort(order).map(([f]) => f)
    // `lang`: achievement categories are translated.
  }, [rows, metric, lang])

  const ownedCount = rows.filter((r) => isMine(metric, r)).length
  // Outfits without all their addons still count as missing; the other side of a quest choice doesn't.
  const missingCount = rows.filter((r) => !r.complete && !r.otherSide).length

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    const list = rows.filter((r) => {
      if (ownership === 'owned' && !isMine(metric, r)) return false
      if (ownership === 'missing' && (r.complete || r.otherSide)) return false
      if (facet && facetOf(metric, r.entry) !== facet) return false
      if (tier && tierOf(r.pct) !== tier) return false
      if (stepFilter && stepKey(r) !== stepFilter) return false
      if (extraFilter && !extraMatches(r, extraFilter)) return false
      if (status && statusOf(r) !== status) return false
      if (account && (account === 'free') !== (r.entry.free === true)) return false
      if (origin && (origin === 'unobtainable') !== (r.unobtainable === true)) return false
      if (logFilter && (logFilter === 'log') !== ((r.entry as QuestEntry).log === true)) return false
      if (stats && !creatureMatches(stats[r.entry.key], weak, deferredDrops)) return false
      if (planning && !r.owned && !resets && blocked.has(r.entry.key)) return false
      if (q) {
        const hay =
          metric === 'achievement'
            ? `${r.entry.name} ${(r.entry as AchievementEntry).description ?? ''}`
            : r.entry.name
        if (!hay.toLowerCase().includes(q)) return false
      }
      return true
    })
    if (listSort === 'recent' && character) {
      // Owned first, newest addition first; the rest by rarity.
      const when = new Map(list.filter((r) => r.owned).map((r) => [r.entry.key, addedAt(character, metric, r.entry.key)]))
      list.sort((a, b) => {
        if (a.owned !== b.owned) return a.owned ? -1 : 1
        if (a.owned) return when.get(b.entry.key)! - when.get(a.entry.key)! || byRarity(a, b)
        return byRarity(a, b)
      })
    } else if (listSort === 'value' || listSort === 'points' || listSort === 'quick') {
      // What's worth doing first, in the plan's order; the rest after, rarest first.
      const cmp = planCompare(listSort, metric)
      list.sort((a, b) => {
        const pa = plan.get(a.entry.key)
        const pb = plan.get(b.entry.key)
        if (pa && pb) return cmp(pa, pb)
        if (pa || pb) return pa ? -1 : 1
        return byRarity(a, b)
      })
    } else if (listSort === 'game') list.sort(gameOrder(metric, character?.sex ?? 'male'))
    else if (listSort === 'grade') list.sort(byGrade)
    else if (listSort === 'doneFirst' || listSort === 'doneLast') list.sort(byDone(listSort === 'doneFirst'))
    else if (listSort === 'name') list.sort((a, b) => a.entry.name.localeCompare(b.entry.name))
    else if (listSort === 'killsLeft') list.sort(byKillsLeft)
    else if (listSort === 'exp') list.sort((a, b) => expOf(b) - expOf(a) || a.entry.name.localeCompare(b.entry.name))
    else if (listSort === 'ratio') list.sort((a, b) => ratioOf(b) - ratioOf(a) || a.entry.name.localeCompare(b.entry.name))
    else if (listSort === 'rarest') list.sort(byRarity)
    else list.sort((a, b) => -byRarity(a, b))
    if (flipped) {
      // The plan's orders keep what's already done after the rest, whichever way they run.
      if (listSort === 'value' || listSort === 'points' || listSort === 'quick') {
        const todo = list.filter((r) => plan.has(r.entry.key))
        return [...todo.reverse(), ...list.filter((r) => !plan.has(r.entry.key))]
      }
      list.reverse()
    }
    return list
  }, [
    rows,
    deferredQuery,
    ownership,
    facet,
    tier,
    stepFilter,
    extraFilter,
    status,
    account,
    origin,
    logFilter,
    stats,
    weak,
    deferredDrops,
    listSort,
    flipped,
    metric,
    character,
    plan,
    blocked,
    resets,
    planning,
  ])

  const shown = visible.slice(0, limit)
  const filtered =
    Boolean(query.trim()) ||
    tier != null ||
    facet != null ||
    stepFilter !== '' ||
    extraFilter !== '' ||
    status !== '' ||
    account !== '' ||
    origin !== '' ||
    logFilter !== '' ||
    weak !== '' ||
    drops.trim() !== ''
  // Each filter's counts, over every row.
  const tally = <K extends string>(of: (r: Row) => K | null) => {
    const out = new Map<K, number>()
    for (const r of rows) {
      const k = of(r)
      if (k != null) out.set(k, (out.get(k) ?? 0) + 1)
    }
    return out
  }
  const statusCounts = tally(statusOf)
  const accountCounts = tally<Account>((r) => (r.entry.free ? 'free' : 'premium'))
  const hasFree = (accountCounts.get('free') ?? 0) > 0
  const unobtainableCount = rows.filter((r) => r.unobtainable).length
  const showOrigin = (metric === 'outfit' || metric === 'mount') && (store != null || unobtainableCount > 0)
  const logCount = metric === 'quest' ? rows.filter((r) => (r.entry as QuestEntry).log).length : 0
  const storeView = origin === 'store' && store != null
  // Hunting areas: the visible creatures grouped by where they live.
  const areas = useMemo(() => {
    if (!areaView) return []
    const list = groupByArea(
      visible,
      (r) => (r.entry as BestiaryEntry).loc,
      (r) => plan.get(r.entry.key),
    ).sort(areaOrder(areaSort))
    if (!flipped) return list
    if (areaSort === 'name') return list.reverse()
    // Places with nothing left stay last.
    return [...list.filter((a) => a.hours != null).reverse(), ...list.filter((a) => a.hours == null)]
  }, [areaView, areaSort, visible, plan, flipped])
  const creatureMetric = isCreatureMetric(metric) ? metric : null
  const entryRow = (r: Row, i: number) => (
    <EntryRow
      key={r.entry.key}
      metric={metric}
      row={r}
      rank={explore && (sort === 'rarest' || sort === 'common') ? i + 1 : undefined}
      added={sort === 'recent' && character && r.owned ? addedFmt(addedAt(character, metric, r.entry.key)) : undefined}
      showOwned={Boolean(character)}
      editable={editable}
      sex={sex}
      catalog={catalog}
      onToggle={() =>
        metric === 'outfit' ? onOutfit?.(r.entry.key, r.owned ? null : 0) : onToggle?.(r.entry.key, !r.owned)
      }
      onAddons={(addons) => onOutfit?.(r.entry.key, addons)}
      onStep={(step) => onStep?.(r.entry.key, step)}
      onExtra={(field, on) => onExtra?.(r.entry.key, field, on)}
      onKills={onKills ? (kills) => onKills(r.entry.key, kills) : undefined}
      onNote={onNote ? (note) => onNote(r.entry.key, note) : undefined}
      onOpen={onOpen}
      plan={plan.get(r.entry.key)}
      scoreGain={planning ? scoreGain : undefined}
      level={planning ? character?.level : undefined}
      showCount
    />
  )
  const stepCounts = useMemo(() => {
    const out = new Map<string, number>()
    for (const r of rows) out.set(stepKey(r), (out.get(stepKey(r)) ?? 0) + 1)
    return out
  }, [rows])
  // Bestiary / bosstiary: also what the visible ones still give, in points.
  const gainLeft = isCreatureMetric(metric) ? visible.reduce((n, r) => n + (plan.get(r.entry.key)?.gain ?? 0), 0) : 0
  const countLabel = [
    `${fmt(visible.length)} ${visible.length === 1 ? METRIC_SINGULAR[metric] : METRIC_LABEL[metric].toLowerCase()}`,
    gainLeft ? `+${fmt(gainLeft)} ${metric === 'bestiary' ? t('sectionUnit.charm') : t('sectionUnit.boss')}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const sex: Sex = character?.sex ?? 'male'

  return (
    <div>
      <ListFilters
        search={{
          value: query,
          onChange: (v) => {
            setQuery(v)
            setLimit(PAGE)
          },
          label: t('cat.search', { what: METRIC_LABEL[metric] }),
          placeholder: t('cat.searchN', {
            n: catalog[metric].length,
            what: METRIC_LABEL[metric].toLowerCase(),
          }),
        }}
        actions={actions}
        sort={
          areaView ? (
            <SortControl
              value={areaSort}
              onChange={(v) => {
                setAreaSort(v)
                setFlipped(false)
              }}
              dir={flip(naturalDir(areaSort, true))}
              onFlip={() => setFlipped((f) => !f)}
              primary={AREA_SORTS.length}
              options={AREA_SORTS.map((s) => ({
                value: s,
                label: sortLabel(s),
              }))}
            />
          ) : (
            <SortControl
              value={sort}
              onChange={(v) => {
                setSort(v)
                setFlipped(false)
              }}
              dir={flip(naturalDir(sort, planning))}
              onFlip={() => setFlipped((f) => !f)}
              primary={primary.length}
              options={sorts.map((s) => ({
                value: s,
                label: sortLabel(s, planning),
              }))}
            />
          )
        }
        view={
          planning &&
          metric === 'bestiary' && (
            <Segmented
              label={t('cat.view')}
              value={view}
              onChange={(v) => {
                setView(v)
                setLimit(PAGE)
              }}
              options={[
                { value: 'creatures', label: t('cat.viewCreatures') },
                { value: 'areas', label: t('cat.viewAreas') },
              ]}
            />
          )
        }
        show={
          character && (
            <Segmented
              label={t('filter.show')}
              value={ownership}
              onChange={(v) => {
                setOwnership(v)
                setLimit(PAGE)
              }}
              options={[
                { value: 'all', label: t('filter.all') },
                {
                  value: 'owned',
                  label: (
                    <>
                      {explore ? t('cat.has') : t('cat.mine')}
                      <span className="count">{ownedCount}</span>
                    </>
                  ),
                },
                {
                  value: 'missing',
                  label: (
                    <>
                      {t('cat.missing')}
                      <span className="count">{missingCount}</span>
                    </>
                  ),
                },
              ]}
            />
          )
        }
        filters={
          <>
            {character && (
              <FilterSelect
                label={t('filter.status')}
                value={status}
                anyLabel={t('filter.all')}
                onChange={(v) => {
                  setStatus(v)
                  setLimit(PAGE)
                }}
                options={STATUSES.map((s) => ({ value: s, label: t(`status.${s}`), count: statusCounts.get(s) ?? 0 }))}
              />
            )}
            {hasFree && (
              <FilterSelect
                label={t('filter.account')}
                value={account}
                anyLabel={t('filter.all')}
                hint={t('filter.accountHint')}
                onChange={(v) => {
                  setAccount(v)
                  setLimit(PAGE)
                }}
                options={(['free', 'premium'] as const).map((a) => ({
                  value: a,
                  label: t(`acctType.${a}`),
                  count: accountCounts.get(a) ?? 0,
                }))}
              />
            )}
            {showOrigin && (
              <FilterSelect
                label={t('filter.origin')}
                value={origin}
                anyLabel={t('filter.all')}
                hint={t('filter.originHint')}
                onChange={(v) => {
                  setOrigin(v)
                  setLimit(PAGE)
                }}
                options={[
                  { value: 'regular' as const, label: t('origin.regular'), count: rows.length - unobtainableCount },
                  ...(store ? [{ value: 'store' as const, label: t('origin.store'), count: store.count }] : []),
                  ...(metric === 'outfit' && character
                    ? [{ value: 'unobtainable' as const, label: t('origin.unobtainable'), count: unobtainableCount }]
                    : []),
                ]}
              />
            )}
            {logCount > 0 && (
              <FilterSelect
                label={t('filter.questLog')}
                value={logFilter}
                anyLabel={t('filter.all')}
                hint={t('filter.questLogHint')}
                onChange={(v) => {
                  setLogFilter(v)
                  setLimit(PAGE)
                }}
                options={[
                  { value: 'log' as const, label: t('questLog.in'), count: logCount },
                  { value: 'nolog' as const, label: t('questLog.out'), count: rows.length - logCount },
                ]}
              />
            )}
            <RarityFilter
              value={tier ?? ''}
              onChange={(v) => {
                setTier(v || null)
                setLimit(PAGE)
              }}
              pcts={rows.map((r) => r.pct)}
            />
            {creatureMetric && character && (
              <FilterSelect
                label={t('cat.step')}
                value={stepFilter}
                onChange={(v) => {
                  setStepFilter(v)
                  setLimit(PAGE)
                }}
                // Lowest first, as the Cyclopedia lists them (bosstiary: No Kills … Mastery).
                options={[
                  {
                    value: 'none',
                    label: creatureMetric === 'bosstiary' ? t('planner.notKilled') : t('cat.notStarted'),
                    count: stepCounts.get('none') ?? 0,
                    disabled: false,
                  },
                  ...(stepCounts.get('unknown')
                    ? [
                        {
                          value: 'unknown',
                          label: t('cat.stepUnknown'),
                          count: stepCounts.get('unknown')!,
                        },
                      ]
                    : []),
                  ...STEP_LABEL[creatureMetric].map((label, st) => ({
                    value: String(st),
                    label,
                    count: stepCounts.get(String(st)) ?? 0,
                  })),
                ]}
              />
            )}
            {ctx.extras && (
              <FilterSelect
                label={t('cat.extras')}
                value={extraFilter}
                anyLabel={t('filter.all')}
                onChange={(v) => {
                  setExtraFilter(v as ExtraFilter)
                  setLimit(PAGE)
                }}
                options={(['echoMissing', 'echoHave', 'animusMissing', 'animusHave'] as const).map((f) => ({
                  value: f,
                  label: t(`cat.${f}`),
                  count: rows.filter((r) => extraMatches(r, f)).length,
                }))}
              />
            )}
            {creatureMetric && (
              <FilterSelect
                label={t('filter.weakTo')}
                value={weak}
                anyLabel={t('filter.all')}
                hint={t('filter.weakToHint')}
                onChange={(v) => {
                  setWeak(v)
                  setLimit(PAGE)
                }}
                options={CREATURE_ELEMENTS.map((el) => ({ value: el, label: t(`element.${el}`) }))}
              />
            )}
            {creatureMetric && (
              <label className="filter-select filter-text">
                <span>{t('filter.drops')}</span>
                <input
                  type="search"
                  value={drops}
                  placeholder={t('filter.dropsHint')}
                  onChange={(e) => {
                    setDrops(e.target.value)
                    setLimit(PAGE)
                  }}
                />
              </label>
            )}
            {facets.length > 1 && (
              <FilterSelect
                label={FACET_LABEL[metric]}
                value={facet ?? ''}
                anyLabel={t('filter.all')}
                onChange={(v) => {
                  setFacet(v || null)
                  setLimit(PAGE)
                }}
                options={facets.map((f) => ({ value: f, label: f }))}
              />
            )}
            {planning && metric === 'achievement' && (
              <FilterCheck
                label={t('planner.countResets')}
                checked={resets}
                count={blocked.size}
                hint={`${t('planner.resetsHelp')}${blocked.size ? ` ${t('planner.resetsHidden', { n: blocked.size })}` : ''}`}
                onChange={(on) => {
                  setResets(on)
                  setLimit(PAGE)
                }}
              />
            )}
          </>
        }
        count={countLabel}
        onClear={
          filtered
            ? () => {
                setQuery('')
                setTier(null)
                setFacet(null)
                setStepFilter('')
                setExtraFilter('')
                setStatus('')
                setAccount('')
                setOrigin('')
                setLogFilter('')
                setWeak('')
                setDrops('')
                setLimit(PAGE)
              }
            : undefined
        }
      />

      {storeView ? (
        store.render(true)
      ) : visible.length === 0 ? (
        <div className="list">
          <div className="empty">
            <h3>{t('cat.nothingHere')}</h3>
            <p>
              {ownership === 'owned' && !query
                ? editable
                  ? t('cat.noneMarked', {
                      what: METRIC_LABEL[metric].toLowerCase(),
                    })
                  : t('cat.noneRecorded', {
                      what: METRIC_LABEL[metric].toLowerCase(),
                    })
                : t('cat.noMatches')}
            </p>
          </div>
        </div>
      ) : areaView ? (
        <div className="area-groups">
          {character && metric === 'bestiary' && (
            <p className="area-groups-map">
              <MapLink to={{ ch: character.id, tab: 'bestiary' }} className="btn btn-sm">
                {t('map.bestiaryOnMap')}
              </MapLink>
            </p>
          )}
          {areas.slice(0, limit).map((a) => (
            <details key={a.place} className="area-group card">
              <summary>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="plan-name">
                    <b>{a.place}</b>
                    <span className="tag">{t('planner.creatures', { n: a.rows.length })}</span>
                  </div>
                  <div className="plan-meta">
                    {a.hours != null ? `${t('planner.hunting', { time: formatHours(a.hours) })} · ` : ''}
                    {a.rows.map((r) => r.entry.name).join(', ')}
                  </div>
                  <PlaceMapLink place={a.place} />
                </div>
                {a.gain > 0 && <span className="gain">+{fmt(a.gain)}</span>}
              </summary>
              <div className="list" role="list">
                {a.rows.map((r, i) => entryRow(r, i))}
              </div>
            </details>
          ))}
        </div>
      ) : (
        <div className="list" role="list">
          {shown.map((r, i) => entryRow(r, i))}
        </div>
      )}
      {!storeView && (areaView ? areas.length : visible.length) > limit && (
        <div className="list-more">
          <button type="button" className="btn btn-sm" onClick={() => setLimit((l) => l + PAGE * 2)}>
            {t('planner.showMore', {
              n: (areaView ? areas.length : visible.length) - limit,
            })}
          </button>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>
        {areaView
          ? `${t('planner.byAreaHelp')} `
          : sort === 'value' || sort === 'points' || sort === 'quick' || (planning && sort === 'common')
            ? `${isCreatureMetric(metric) ? t('planner.bestValueHelp') : (SORT_HELP[metric] ?? '')} `
            : ''}
        {editable ? t('cat.editHint') : t('cat.viewHint')}
      </p>
      {store && origin === '' && <div style={{ marginTop: 12 }}>{store.render(false)}</div>}
      <EntryDetailsDialog
        catalog={catalog}
        metric={metric}
        entry={opened}
        onClose={() => setOpened(null)}
        owned={opened && character ? ctx.owned.has(opened.key) : undefined}
        ownedStep={opened && character && isCreatureMetric(metric) ? ctx.owned.get(opened.key) : undefined}
      />
    </div>
  )
}

/** A row's step for the Step filter: 'none' (not started), 'unknown', or the step number. */
function stepKey(r: Row): string {
  if (!r.owned) return 'none'
  return r.step == null ? 'unknown' : String(r.step)
}

/** Kills still needed first; unknown thresholds and completed ones last. */
function byKillsLeft(a: Row, b: Row): number {
  const la = a.complete ? Infinity : (a.left ?? 1e12)
  const lb = b.complete ? Infinity : (b.left ?? 1e12)
  return la - lb || a.entry.name.localeCompare(b.entry.name)
}

const expOf = (r: Row) => (r.entry as BestiaryEntry).exp ?? -1
/** Experience per hit point: how fast a creature levels you for the damage it takes. */
const ratioOf = (r: Row) => {
  const e = r.entry as BestiaryEntry
  return e.exp != null && e.hp ? e.exp / e.hp : -1
}

/** Whether a creature passes the weakness and loot filters (unknown stats pass neither). */
function creatureMatches(s: CreatureStatsMap[string] | undefined, weak: CreatureElement | '', drops: string): boolean {
  if (weak && !((s?.res?.[weak] ?? 0) > 100)) return false
  const q = drops.trim().toLowerCase()
  if (q && !s?.loot?.some(([name]) => name.toLowerCase().includes(q))) return false
  return true
}
