/**
 * The one way to browse and edit a category: the full catalog as a searchable checklist, with
 * rarity on every row and each entry's picture in a slot big enough for outfits and mounts. Used by the character page
 * (editable), shared characters (read-only) and Explore (no character). Bestiary rows also carry
 * the monster's Echo Warden and Animus Mastery, as the Cyclopedia shows them on its entry.
 */
import { MapLink } from './map/MapDialog'
import { useMemo, useState, type ReactNode } from 'react'
import {
  holderPct,
  isMonsterMetric,
  METRIC_LABEL,
  STEP_LABEL,
  STEP_MAX,
  METRIC_SINGULAR,
  normalizeLookup,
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
import { byDone, gameOrder, ordinal } from '../lib/gameOrder'
import { useCountResets } from '../data/prefs'
import {
  achievementPlan,
  bestiaryPlan,
  bossPlan,
  byValue,
  mountPlan,
  outfitPlan,
  questPlan,
  type PlanItem,
} from '../lib/planner'
import { blockedAchievements, outfitExclusions, type OutfitBlock } from '../lib/questChoices'
import { BOSS_CLASSES, monsterEchoPoints, type BossClass } from '@tibia100/shared/completion'
import { killThresholds } from '../data/characterFile'
import { MONSTER_ELEMENTS, monsterStatsNow, useMonsterStats, type MonsterElement } from '../data/monsters'
import { EntryDetailsDialog } from './EntryDetails'
import { FilterCheck, ListBar } from './ListControls'
import { rarityFilter, useListView, type ListFilter, type ListSort } from './useListView'
import { fmt, fmtDate, labels, t, useLang } from '../i18n'

import { EntryRow, type ExtraField, type Row } from './CategoryRow'

/**
 * Whether a row is under "mine". Bestiary and bosstiary: only what's done (completed / mastered),
 * so "mine" and "missing" split the list. Elsewhere anything held (outfits missing addons are both).
 */
function isMine(metric: Metric, r: Row): boolean {
  return isMonsterMetric(metric) ? r.complete : r.owned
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
    : isMonsterMetric(metric)
      ? ['value', 'points', 'quick']
      : metric === 'achievement'
        ? ['value', 'points']
        : ['value', 'points']
  const out: Sort[] = [...plan, ...(withCharacter && isMonsterMetric(metric) ? (['killsLeft'] as Sort[]) : [])]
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
const hasPoints = (metric: Metric) => isMonsterMetric(metric) || metric === 'achievement'

/**
 * The sorts shown as buttons, the same four in every category: difficulty (the default: it tells
 * every row apart, where value or prize can be the same for all of them), value, prize and the
 * game's own order, each reversible. Difficulty is the length of the hunt for monsters and bosses
 * and how common the entry is elsewhere. Quests, outfits and mounts give no points: there the
 * prize is how rare the entry is. Without a character there is nothing to plan: rarity, the game's
 * order and the name.
 */
function primarySorts(metric: Metric, withCharacter: boolean): Sort[] {
  if (!withCharacter) return ['rarest', 'game', 'name']
  return [isMonsterMetric(metric) ? 'quick' : 'common', 'value', 'points', 'game']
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
  if (isMonsterMetric(metric)) {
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
const EXTRA_FILTERS = ['echoMissing', 'echoHave', 'animusMissing', 'animusHave'] as const

/** Where a row stands: finished, started (owned without every addon or step, kills
 * recorded, marked in progress), or untouched. */
type Status = 'done' | 'progress' | 'none'
const STATUSES: Status[] = ['done', 'progress', 'none']

export function statusOf(r: Row): Status {
  if (r.complete) return 'done'
  if (r.owned || (r.kills ?? 0) > 0 || r.active) return 'progress'
  return 'none'
}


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
    else if (isMonsterMetric(metric)) {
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
  if (isMonsterMetric(metric)) {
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
      // Monsters without a known difficulty have no Echo Warden bonus to show.
      if (monsterEchoPoints(entry as BestiaryEntry) > 0) row.echo = extras.echo.has(entry.key)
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
  /** Bestiary: tick a monster's Echo Warden or Animus Mastery. Quests: mark one in progress. */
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
  // A character's page opens on what's left, best first.
  const planning = Boolean(character) && !explore
  const [resets, setResets] = useCountResets()
  const [opened, setOpened] = useState<AnyEntry | null>(null)
  // Clicking an entry always opens its details; in edit mode the checkbox marks it.
  const onOpen = (entry: AnyEntry) => setOpened(entry)
  const lang = useLang()
  const sex: Sex = character?.sex ?? 'male'

  const ctx = useMemo(() => {
    const c = rowContext(metric, character)
    if (character && metric === 'outfit') c.otherSide = outfitExclusions(catalog, character).blocked
    return c
  }, [catalog, metric, character])
  const allRows: Row[] = useMemo(
    () => (catalog[metric] as AnyEntry[]).map((entry) => buildRow(catalog, metric, entry, ctx)),
    [catalog, metric, ctx],
  )

  const plan = useMemo(
    () => (character && planning ? planOf(catalog, metric, character, resets) : new Map<string, PlanItem>()),
    [catalog, metric, character, planning, resets],
  )
  // Achievements on quest sides the character didn't take (only reachable with a costly reset):
  // left out of the plan unless resets count.
  const blocked = useMemo(
    () => (character && metric === 'achievement' ? blockedAchievements(catalog, character.achievement) : new Map()),
    [catalog, metric, character],
  )
  const rows = useMemo(
    () => (planning && !resets && blocked.size ? allRows.filter((r) => r.owned || !blocked.has(r.entry.key)) : allRows),
    [allRows, planning, resets, blocked],
  )

  const facets = useMemo(() => {
    const counts = new Map<string, number>()
    for (const r of allRows) {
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
  }, [allRows, metric, lang])

  // ---- sorts
  // The button sorts first, then the rest (the "More" dropdown).
  const primary = primarySorts(metric, planning)
  const sortKeys: Sort[] = [...primary, ...sortsFor(metric, planning).filter((s) => !primary.includes(s))]
  const sortDef = (s: Sort): ListSort<Row> => {
    const label = sortLabel(s, planning)
    const dir = naturalDir(s, planning)
    switch (s) {
      case 'value':
      case 'points':
      case 'quick': {
        // What's worth doing first, in the plan's order; the rest after, rarest first.
        const cmp = planCompare(s, metric)
        const sign = dir === 'desc' ? -1 : 1
        return {
          label,
          dir,
          compare: (a, b) => sign * cmp(plan.get(a.entry.key)!, plan.get(b.entry.key)!),
          last: { when: (r) => !plan.has(r.entry.key), compare: byRarity },
        }
      }
      case 'recent': {
        // Owned, newest addition first; the rest by rarity.
        const when = (r: Row) => (character ? addedAt(character, metric, r.entry.key) : 0)
        return { label, dir, compare: (a, b) => when(a) - when(b), last: { when: (r) => !r.owned, compare: byRarity } }
      }
      case 'game':
        return { label, dir, compare: gameOrder(metric, sex) }
      case 'grade':
        return { label, dir, compare: (a, b) => gradeOf(a) - gradeOf(b) }
      case 'doneFirst':
      case 'doneLast':
        return { label, dir, compare: byDone(s === 'doneFirst') }
      case 'name':
        return { label, dir, compare: byName }
      case 'killsLeft':
        // Completed ones last; unknown thresholds after the known.
        return {
          label,
          dir,
          compare: (a, b) => (a.left ?? 1e12) - (b.left ?? 1e12),
          last: { when: (r) => r.complete, compare: byName },
        }
      case 'exp':
        return { label, dir, compare: (a, b) => expOf(a) - expOf(b) }
      case 'ratio':
        return { label, dir, compare: (a, b) => ratioOf(a) - ratioOf(b) }
      case 'rarest':
        return { label, dir, compare: rarity }
      case 'common':
        // With a character this is difficulty: the most common (easiest) first.
        return { label, dir, compare: planning ? (a, b) => -rarity(a, b) : rarity }
    }
  }
  const sorts = Object.fromEntries(sortKeys.map((s) => [s, sortDef(s)])) as Record<Sort, ListSort<Row>>

  // ---- filters
  const monsterMetric = isMonsterMetric(metric) ? metric : null
  const unobtainableCount = allRows.filter((r) => r.unobtainable).length
  const showOrigin = (metric === 'outfit' || metric === 'mount') && (store != null || unobtainableCount > 0)
  const hasLog = metric === 'quest' && allRows.some((r) => (r.entry as QuestEntry).log)
  const hasFree = allRows.some((r) => r.entry.free)
  const hasUnknownStep = monsterMetric != null && allRows.some((r) => r.owned && r.step == null)
  // Combat numbers and loot: read once loaded (`useMonsterStats` below loads them on demand).
  // Until then the weakness and loot filters let everything through.
  const statOf = (r: Row) => monsterStatsNow()?.[r.entry.key]
  const loaded = () => monsterStatsNow() != null
  const filters: Record<string, ListFilter<Row>> = {
    ...(character && {
      show: {
        kind: 'show',
        label: t('filter.show'),
        initial: planning ? 'missing' : 'all',
        options: [
          { value: 'all', label: t('filter.all') },
          { value: 'owned', label: (n: number) => countLabelled(explore ? t('cat.has') : t('cat.mine'), n) },
          { value: 'missing', label: (n: number) => countLabelled(t('cat.missing'), n) },
        ],
        // Outfits without all their addons still count as missing; the other side of a quest choice doesn't.
        match: (r: Row, v: string) => (v === 'owned' ? isMine(metric, r) : v === 'missing' ? !r.complete && !r.otherSide : true),
      },
      status: {
        kind: 'choice',
        label: t('filter.status'),
        anyLabel: t('filter.all'),
        options: STATUSES.map((st) => ({ value: st, label: t(`status.${st}`) })),
        match: (r: Row, v: string) => statusOf(r) === v,
      },
    }),
    ...(hasFree && {
      account: {
        kind: 'choice',
        label: t('filter.account'),
        anyLabel: t('filter.all'),
        hint: t('filter.accountHint'),
        options: (['free', 'premium'] as const).map((a) => ({ value: a, label: t(`acctType.${a}`) })),
        match: (r: Row, v: string) => (v === 'free') === (r.entry.free === true),
      },
    }),
    ...(showOrigin && {
      origin: {
        kind: 'choice',
        label: t('filter.origin'),
        anyLabel: t('filter.all'),
        hint: t('filter.originHint'),
        options: [
          { value: 'regular', label: t('origin.regular') },
          // The store's items aren't rows: picking it shows the store's list instead.
          ...(store ? [{ value: 'store', label: t('origin.store'), count: store.count }] : []),
          ...(metric === 'outfit' && character ? [{ value: 'unobtainable', label: t('origin.unobtainable') }] : []),
        ],
        match: (r: Row, v: string) => v !== 'store' && (v === 'unobtainable') === (r.unobtainable === true),
      },
    }),
    ...(hasLog && {
      log: {
        kind: 'choice',
        label: t('filter.questLog'),
        anyLabel: t('filter.all'),
        hint: t('filter.questLogHint'),
        options: [
          { value: 'log', label: t('questLog.in') },
          { value: 'nolog', label: t('questLog.out') },
        ],
        match: (r: Row, v: string) => (v === 'log') === ((r.entry as QuestEntry).log === true),
      },
    }),
    rarity: rarityFilter(t('filter.rarity'), (r: Row) => r.pct),
    ...(monsterMetric &&
      character && {
        step: {
          kind: 'choice',
          label: t('cat.step'),
          // Lowest first, as the Cyclopedia lists them (bosstiary: No Kills … Mastery).
          options: [
            { value: 'none', label: monsterMetric === 'bosstiary' ? t('planner.notKilled') : t('cat.notStarted') },
            ...(hasUnknownStep ? [{ value: 'unknown', label: t('cat.stepUnknown') }] : []),
            ...STEP_LABEL[monsterMetric].map((label, st) => ({ value: String(st), label })),
          ],
          match: (r: Row, v: string) => stepKey(r) === v,
        },
      }),
    ...(ctx.extras && {
      extras: {
        kind: 'choice',
        label: t('cat.extras'),
        anyLabel: t('filter.all'),
        options: EXTRA_FILTERS.map((f) => ({ value: f, label: t(`cat.${f}`) })),
        match: (r: Row, v: string) => extraMatches(r, v as ExtraFilter),
      },
    }),
    ...(monsterMetric && {
      weak: {
        kind: 'choice',
        label: t('filter.weakTo'),
        anyLabel: t('filter.all'),
        hint: t('filter.weakToHint'),
        noCounts: true,
        options: MONSTER_ELEMENTS.map((el) => ({ value: el, label: t(`element.${el}`) })),
        match: (r: Row, v: string) => !loaded() || (statOf(r)?.res?.[v as MonsterElement] ?? 0) > 100,
      },
      drops: {
        kind: 'text',
        label: t('filter.drops'),
        placeholder: t('filter.dropsHint'),
        match: (r: Row, q: string) => !loaded() || Boolean(statOf(r)?.loot?.some(([name]) => normalizeLookup(name).includes(q))),
      },
    }),
    ...(facets.length > 1 && {
      facet: {
        kind: 'choice',
        label: FACET_LABEL[metric],
        anyLabel: t('filter.all'),
        options: facets.map((f) => ({ value: f, label: f })),
        match: (r: Row, v: string) => facetOf(metric, r.entry) === v,
      },
    }),
  }

  const list = useListView(rows, {
    scope: `${planning ? 'char' : 'all'}.${metric}`,
    sorts,
    defaultSort: planning ? sortKeys[0]! : 'rarest',
    primary: primary.length,
    tieBreak: byName,
    search: (r) => (metric === 'achievement' ? [r.entry.name, (r.entry as AchievementEntry).description ?? ''] : r.entry.name),
    filters,
    page: PAGE,
  })
  // Combat numbers and loot load only once a filter needs them.
  useMonsterStats(monsterMetric != null && (list.value('weak') !== '' || String(list.value('drops')).trim() !== ''))
  const sort = list.sort.value
  const visible = list.items
  const origin = list.value('origin')
  const storeView = origin === 'store' && store != null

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
  // Bestiary / bosstiary: also what the visible ones still give, in points.
  const gainLeft = isMonsterMetric(metric) ? visible.reduce((n, r) => n + (plan.get(r.entry.key)?.gain ?? 0), 0) : 0
  const countLabel = (n: number) =>
    [
      `${fmt(n)} ${n === 1 ? METRIC_SINGULAR[metric] : METRIC_LABEL[metric].toLowerCase()}`,
      gainLeft ? `+${fmt(gainLeft)} ${metric === 'bestiary' ? t('sectionUnit.charm') : t('sectionUnit.boss')}` : null,
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <div>
      <ListBar
        list={list}
        search={{
          label: t('cat.search', { what: METRIC_LABEL[metric] }),
          placeholder: t('cat.searchN', {
            n: catalog[metric].length,
            what: METRIC_LABEL[metric].toLowerCase(),
          }),
        }}
        actions={
          <>
            {actions}
            {/* Where to hunt: the map's Bestiary tool (points and time per subarea). */}
            {character && metric === 'bestiary' && (
              <MapLink to={{ tab: 'bestiary' }} className="btn">
                {t('map.bestiaryOnMap')}
              </MapLink>
            )}
          </>
        }
        count={countLabel}
        settings={
          planning &&
          metric === 'achievement' && (
            <FilterCheck
              label={t('planner.countResets')}
              checked={resets}
              count={blocked.size}
              hint={`${t('planner.resetsHelp')}${blocked.size ? ` ${t('planner.resetsHidden', { n: blocked.size })}` : ''}`}
              onChange={setResets}
            />
          )
        }
      />

      {storeView ? (
        store.render(true)
      ) : visible.length === 0 ? (
        <div className="list">
          <div className="empty">
            <h3>{t('cat.nothingHere')}</h3>
            <p>
              {list.value('show') === 'owned' && !list.query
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
      ) : (
        <div className="list" role="list">
          {list.shown.map((r, i) => entryRow(r, i))}
        </div>
      )}
      {!storeView && list.more > 0 && (
        <div className="list-more">
          <button type="button" className="btn btn-sm" onClick={list.showMore}>
            {t('planner.showMore', { n: list.more })}
          </button>
        </div>
      )}
      <p className="muted small mt-10">
        {sort === 'value' || sort === 'points' || sort === 'quick' || (planning && sort === 'common')
          ? `${isMonsterMetric(metric) ? t('planner.bestValueHelp') : (SORT_HELP[metric] ?? '')} `
          : ''}
        {editable ? t('cat.editHint') : t('cat.viewHint')}
      </p>
      {store && origin === '' && <div className="mt-12">{store.render(false)}</div>}
      <EntryDetailsDialog
        catalog={catalog}
        metric={metric}
        entry={opened}
        onClose={() => setOpened(null)}
        owned={opened && character ? ctx.owned.has(opened.key) : undefined}
        ownedStep={opened && character && isMonsterMetric(metric) ? ctx.owned.get(opened.key) : undefined}
        ownedKills={opened && character && isMonsterMetric(metric) ? character.kills?.[metric]?.[opened.key] : undefined}
        world={character?.world}
      />
    </div>
  )
}

/** A row's step for the Step filter: 'none' (not started), 'unknown', or the step number. */
function stepKey(r: Row): string {
  if (!r.owned) return 'none'
  return r.step == null ? 'unknown' : String(r.step)
}

const byName = (a: Row, b: Row) => a.entry.name.localeCompare(b.entry.name)
/** Rarer first; nobody-has-it (no share known) before the rest. Ties are left to the list's tie-break. */
const rarity = (a: Row, b: Row) => (a.pct == null || b.pct == null ? (a.pct == null ? -1 : 0) + (b.pct == null ? 1 : 0) : a.pct - b.pct)
const gradeOf = (r: Row) => (r.entry as AchievementEntry).grade ?? 0
/** A show option's label with its count. */
const countLabelled = (label: string, n: number) => (
  <>
    {label}
    <span className="count">{fmt(n)}</span>
  </>
)

const expOf = (r: Row) => (r.entry as BestiaryEntry).exp ?? -1
/** Experience per hit point: how fast a monster levels you for the damage it takes. */
const ratioOf = (r: Row) => {
  const e = r.entry as BestiaryEntry
  return e.exp != null && e.hp ? e.exp / e.hp : -1
}
