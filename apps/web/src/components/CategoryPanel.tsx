/**
 * The one way to browse and edit a category: the full catalog as a searchable checklist, with
 * rarity on every row and each entry's picture in a slot big enough for outfits and mounts. Used by the character page
 * (editable), shared characters (read-only) and Explore (no character). Bestiary rows also carry
 * the creature's Echo Warden and Animus Mastery, as the Cyclopedia shows them on its entry.
 */
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import {
  animusPct,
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
import { byRarity, completeAddons, outfitComplete, outfitFullPct } from '../lib/insights'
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
} from '../lib/completion'
import { blockedAchievements } from '../lib/questChoices'
import { echoPointsFor } from '@tibia100/shared/completion'
import { formatPct, tierOf, type Tier } from '../lib/rarity'
import { EntryDetailsDialog } from './EntryDetails'
import { CheckButton, RarityCell, Segmented, StepBar } from './ui'
import { EntryArt } from './Slot'
import { formatHours } from './Planner'
import { assetUrl } from '../lib/paths'
import { FilterCheck, FilterSelect, ListFilters, RarityFilter, SortControl } from './ListControls'
import { ListRow } from './ListRow'
import { fmt, fmtDate, labels, t, useLang, useT } from '../i18n'

type Ownership = 'all' | 'owned' | 'missing'
type View = 'creatures' | 'areas'
const VIEWS: View[] = ['creatures', 'areas']
/** The sorts that make sense for hunting areas (see `areaOrder`). */
const AREA_SORTS = ['value', 'points', 'quick', 'name'] as const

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
  'value' | 'points' | 'quick' | 'game' | 'rarest' | 'common' | 'name' | 'recent' | 'grade' | 'doneFirst' | 'doneLast'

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
        : ['value']
  const out: Sort[] = [...plan, 'game', 'rarest', 'common', 'name']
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
})

function sortLabel(s: Sort, metric: Metric): string {
  if (s !== 'value') return SORT_LABEL[s]
  return isCreatureMetric(metric) ? t('planner.bestValue') : t('planner.mostCommon')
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

/** Bosstiary categories, as the Cyclopedia's filter lists them. */
const BOSS_CLASSES = ['Bane', 'Archfoe', 'Nemesis']

const FACET_LABEL: Record<Metric, string> = labels({
  achievement: 'facet.category',
  bestiary: 'facet.class',
  bosstiary: 'facet.class',
  quest: 'facet.type',
  outfit: 'facet.type',
  mount: 'facet.type',
})

/** `pct`: the entry's rarity (outfits: complete, i.e. with their addons). `complete`: owned and, for
 * outfits, with every addon it can have. */
type Row = {
  entry: AnyEntry
  pct: number | null
  owned: boolean
  complete: boolean
  addons?: number
  /** Bestiary / bosstiary: the character's step (undefined: unknown or not owned). */
  step?: number
  /** Bestiary, with a character: its Echo Warden defeated, its Animus Mastery unlocked. */
  echo?: boolean
  animus?: boolean
}

/** Bestiary filter on the Echo Warden / Animus Mastery ('' any). */
type ExtraFilter = '' | 'echoMissing' | 'echoHave' | 'animusMissing' | 'animusHave'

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

export function CategoryPanel({
  catalog,
  metric,
  character,
  editable = false,
  onToggle,
  onOutfit,
  onStep,
  onExtra,
  actions,
  explore = false,
}: {
  catalog: Catalog
  metric: Metric
  character?: Character
  editable?: boolean
  onToggle?: (key: string, on: boolean) => void
  onOutfit?: (key: string, addons: number | null) => void
  onStep?: (key: string, step: number | null) => void
  /** Bestiary: tick a creature's Echo Warden or Animus Mastery. */
  onExtra?: (key: string, field: 'echo' | 'animus', on: boolean) => void
  actions?: ReactNode
  explore?: boolean
}) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  // A character's page opens on what's left, best first.
  const planning = Boolean(character) && !explore
  const [ownership, setOwnership] = useState<Ownership>(planning ? 'missing' : 'all')
  const sorts = sortsFor(metric, planning)
  const [sort, setSort] = useSortPref<Sort>(
    `${planning ? 'char' : 'all'}.${metric}`,
    sorts,
    planning ? 'value' : 'rarest',
  )
  // Bestiary with a character: the creatures, or where to hunt them (grouped by hunting area).
  const [view, setView] = useSortPref<View>('char.bestiary.view', VIEWS, 'creatures')
  const areaView = planning && metric === 'bestiary' && view === 'areas'
  const [areaSort, setAreaSort] = useSortPref<Sort>('char.bestiary.areas', AREA_SORTS, 'value')
  // The creatures' order (inside each area too, in the areas view).
  const listSort = areaView ? areaSort : sort
  const [resets, setResets] = useCountResets()
  const [facet, setFacet] = useState<string | null>(null)
  const [tier, setTier] = useState<Tier | null>(null)
  /** Bestiary / bosstiary: '' any, 'none' not started, 'unknown', or a step number. */
  const [stepFilter, setStepFilter] = useState('')
  const [extraFilter, setExtraFilter] = useState<ExtraFilter>('')
  const [limit, setLimit] = useState(PAGE)
  const [opened, setOpened] = useState<AnyEntry | null>(null)
  // Clicking an entry always opens its details; in edit mode the checkbox marks it.
  const onOpen = (entry: AnyEntry) => setOpened(entry)
  const lang = useLang()

  const owned = useMemo(() => {
    if (!character) return new Map<string, number>()
    if (metric === 'outfit') return new Map(Object.entries(character.outfit))
    if (isCreatureMetric(metric)) {
      const steps = character.steps?.[metric] ?? {}
      return new Map(character[metric].map((k) => [k, steps[k] ?? -1]))
    }
    return new Map(character[metric].map((k) => [k, 0]))
  }, [character, metric])

  const extras = useMemo(
    () =>
      character && metric === 'bestiary'
        ? {
            echo: new Set(character.echo ?? []),
            animus: new Set(character.animus ?? []),
          }
        : null,
    [character, metric],
  )

  const rows: Row[] = useMemo(
    () =>
      (catalog[metric] as AnyEntry[]).map((entry) => {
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
          if (extras) {
            // Creatures without a known difficulty have no Echo Warden bonus to show.
            if (echoPointsFor((entry as BestiaryEntry).difficulty) > 0) row.echo = extras.echo.has(entry.key)
            row.animus = extras.animus.has(entry.key)
          }
          return row
        }
        const complete = has && (!outfit || outfitComplete(outfit, addons))
        return { entry, pct, owned: has, complete, addons }
      }),
    [catalog, metric, owned, extras],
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
        ? (a: [string, number], b: [string, number]) => BOSS_CLASSES.indexOf(a[0]) - BOSS_CLASSES.indexOf(b[0])
        : metric === 'bestiary'
          ? (a: [string, number], b: [string, number]) => ordinal(a[0], b[0])
          : (a: [string, number], b: [string, number]) => b[1] - a[1]
    return [...counts.entries()].sort(order).map(([f]) => f)
    // `lang`: achievement categories are translated.
  }, [rows, metric, lang])

  const ownedCount = rows.filter((r) => isMine(metric, r)).length
  // Outfits without all their addons still count as missing.
  const missingCount = rows.filter((r) => !r.complete).length

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    const list = rows.filter((r) => {
      if (ownership === 'owned' && !isMine(metric, r)) return false
      if (ownership === 'missing' && r.complete) return false
      if (facet && facetOf(metric, r.entry) !== facet) return false
      if (tier && tierOf(r.pct) !== tier) return false
      if (stepFilter && stepKey(r) !== stepFilter) return false
      if (extraFilter && !extraMatches(r, extraFilter)) return false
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
    else if (listSort === 'rarest') list.sort(byRarity)
    else list.sort((a, b) => -byRarity(a, b))
    return list
  }, [
    rows,
    deferredQuery,
    ownership,
    facet,
    tier,
    stepFilter,
    extraFilter,
    listSort,
    metric,
    character,
    plan,
    blocked,
    resets,
    planning,
  ])

  const shown = visible.slice(0, limit)
  const filtered = Boolean(query.trim()) || tier != null || facet != null || stepFilter !== '' || extraFilter !== ''
  // Hunting areas: the visible creatures grouped by where they live.
  const areas = useMemo(
    () =>
      areaView
        ? groupByArea(
            visible,
            (r) => (r.entry as BestiaryEntry).loc,
            (r) => plan.get(r.entry.key),
          ).sort(areaOrder(areaSort))
        : [],
    [areaView, areaSort, visible, plan],
  )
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
      onOpen={onOpen}
      plan={plan.get(r.entry.key)}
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
              onChange={setAreaSort}
              options={AREA_SORTS.map((s) => ({
                value: s,
                label: sortLabel(s, metric),
              }))}
            />
          ) : (
            <SortControl
              value={sort}
              onChange={setSort}
              options={sorts.map((s) => ({
                value: s,
                label: sortLabel(s, metric),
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
            {extras && (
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
                setLimit(PAGE)
              }
            : undefined
        }
      />

      {visible.length === 0 ? (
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
      {(areaView ? areas.length : visible.length) > limit && (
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
          : sort === 'value' || sort === 'points' || sort === 'quick'
            ? `${isCreatureMetric(metric) ? t('planner.bestValueHelp') : (SORT_HELP[metric] ?? '')} `
            : ''}
        {editable ? t('cat.editHint') : t('cat.viewHint')}
      </p>
      <EntryDetailsDialog
        catalog={catalog}
        metric={metric}
        entry={opened}
        onClose={() => setOpened(null)}
        owned={opened && character ? owned.has(opened.key) : undefined}
        ownedStep={opened && character && isCreatureMetric(metric) ? owned.get(opened.key) : undefined}
      />
    </div>
  )
}

function EntryRow({
  metric,
  row,
  rank,
  showOwned,
  editable,
  sex,
  catalog,
  onToggle,
  onAddons,
  onStep,
  onExtra,
  onOpen,
  showCount,
  added,
  plan,
}: {
  metric: Metric
  row: Row
  rank?: number
  /** "Added …" label (Recently added sort). */
  added?: string
  /** A character is shown: mention ownership on ranked (explore) rows. */
  showOwned: boolean
  editable: boolean
  sex: Sex
  catalog: Catalog
  onToggle: () => void
  /** Outfits: the next addons bitmask. */
  onAddons?: (addons: number) => void
  onStep?: (step: number | null) => void
  onExtra?: (field: 'echo' | 'animus', on: boolean) => void
  onOpen?: (entry: AnyEntry) => void
  showCount?: boolean
  /** What's still worth doing (with a character): points to gain and the effort. */
  plan?: PlanItem
}) {
  const { entry, pct, owned } = row
  const t = useT()
  const creature = isCreatureMetric(metric) ? metric : null
  const tier = tierOf(pct)
  const sub = subtitle(metric, entry, catalog)
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const addons = row.addons ?? 0
  const hasAddons = outfit != null && outfit.addonRule !== 'none'
  // Only one Yalaharian addon can be had: picking one replaces the other.
  const toggleAddon = (bit: number) => onAddons?.(outfit?.addonRule === 'one' ? (addons & bit ? 0 : bit) : addons ^ bit)
  const achievement = metric === 'achievement' ? (entry as AchievementEntry) : null
  const meta = [
    added ? (
      <b key="added" className="added-tag">
        {t('cat.added', { date: added })}
      </b>
    ) : null,
    // Hunting: what the next step gives and takes, and where. Outfits: what's still missing.
    plan && creature ? (
      <b key="gain" className="gain-inline">
        +{fmt(plan.gain)} {creature === 'bestiary' ? t('sectionUnit.charm') : t('sectionUnit.boss')}
      </b>
    ) : null,
    plan && (creature || outfit) ? plan.effort : null,
    sub,
    metric === 'bestiary' && !showOwned ? animusMeta(catalog, entry as BestiaryEntry) : null,
    plan && creature && plan.loc?.length ? plan.loc.join(', ') : null,
    outfit && hasAddons && showOwned && owned && !editable ? (
      <b key="addons" className={row.complete ? undefined : 'incomplete'}>
        {addons === 3 ? t('cat.fullAddons') : addons ? t('cat.addonN', { n: addons }) : t('cat.noAddonsCap')}
        {row.complete && addons !== 3 ? ` ${t('cat.completeParen')}` : ''}
      </b>
    ) : null,
    showOwned && rank != null && (creature ? row.complete : owned) ? (
      <b key="have" style={{ color: 'var(--ok)' }}>
        {t('cat.youHave')}
      </b>
    ) : null,
  ].filter((x) => x != null && x !== '')
  return (
    <ListRow
      as="div"
      rank={rank}
      lead={
        editable ? (
          <CheckButton on={owned} label={t('cat.iHave', { name: entry.name })} onToggle={onToggle} />
        ) : undefined
      }
      art={
        <EntryArt
          metric={metric}
          entry={entry}
          sex={sex}
          addons={outfit ? (owned ? addons : completeAddons(outfit)) : undefined}
        />
      }
      tier={tier}
      // While editing, the checkbox says it; otherwise a check on the slot. Creatures and bosses only
      // get the check at their last step (a started entry shows its steps, unchecked and not dimmed).
      badges={
        row.echo != null || row.animus != null ? (
          <CreatureBadges entry={entry as BestiaryEntry} row={row} onExtra={editable ? onExtra : undefined} />
        ) : undefined
      }
      owned={showOwned ? (owned ? (editable || (creature && !row.complete) ? undefined : true) : false) : undefined}
      name={entry.name}
      tags={
        <>
          {outfit?.type === 'Special' && <span className="tag">{t('cat.special')}</span>}
          {achievement?.grade != null && (
            <span className="grade" aria-label={t('cat.grade', { n: achievement.grade })}>
              {'◆'.repeat(achievement.grade)}
            </span>
          )}
          {achievement?.secret && <span className="tag">{t('plan.secret')}</span>}
        </>
      }
      meta={meta.length ? meta.flatMap((m, i) => (i ? [' · ', m] : [m])) : undefined}
      right={<RarityCell pct={pct} count={showCount ? entry.holders : undefined} />}
      onOpen={onOpen ? () => onOpen(entry) : null}
      hint={achievement?.spoiler}
    >
      {editable && owned && hasAddons && (
        <div className="addon-pips">
          <button type="button" className="pip" aria-pressed={(addons & 1) > 0} onClick={() => toggleAddon(1)}>
            {t('cat.addonN', { n: 1 })}
          </button>
          <button type="button" className="pip" aria-pressed={(addons & 2) > 0} onClick={() => toggleAddon(2)}>
            {t('cat.addonN', { n: 2 })}
          </button>
        </div>
      )}
      {creature && showOwned && (owned || editable) && (
        <div className="row-steps">
          {owned && row.step == null && !editable ? (
            <span className="step-unknown">{t('cat.stepUnknown')}</span>
          ) : (
            <StepBar
              metric={creature}
              step={owned ? row.step : undefined}
              onChange={editable && onStep ? (s) => onStep(s) : undefined}
            />
          )}
        </div>
      )}
    </ListRow>
  )
}

/** Explore: how many characters have the creature's Animus Mastery. */
function animusMeta(catalog: Catalog, e: BestiaryEntry): string | null {
  const p = animusPct(catalog, e)
  return p == null ? null : t('cat.animusPct', { pct: formatPct(p) })
}

/** The Cyclopedia's own corner marks (20×20, from the game client). */
const BADGE_ANIMUS = assetUrl('sprites/cyclopedia/indicator_soulcore.png')
const BADGE_ECHO = assetUrl('sprites/cyclopedia/indicator_charmpoints.png')

/**
 * A bestiary row's Animus Mastery (top left) and Echo Warden (top right), pinned to the creature's
 * slot as the Cyclopedia shows them: only once unlocked. While editing both show, faded when not
 * yet had, and tick on and off.
 */
function CreatureBadges({
  entry,
  row,
  onExtra,
}: {
  entry: BestiaryEntry
  row: Row
  onExtra?: (field: 'echo' | 'animus', on: boolean) => void
}) {
  const t = useT()
  const points = echoPointsFor(entry.difficulty)
  return (
    <>
      {row.animus != null && (
        <CreatureBadge
          field="animus"
          on={row.animus}
          src={BADGE_ANIMUS}
          // The client's wording; while editing, what ticking it means.
          tip={row.animus ? t('cat.animusTip') : t('cat.animusTipOff')}
          onExtra={onExtra}
        />
      )}
      {row.echo != null && (
        <CreatureBadge
          field="echo"
          on={row.echo}
          src={BADGE_ECHO}
          tip={row.echo ? t('cat.echoTip', { n: points }) : t('cat.echoTipOff', { n: points })}
          onExtra={onExtra}
        />
      )}
    </>
  )
}

function CreatureBadge({
  field,
  on,
  src,
  tip,
  onExtra,
}: {
  field: 'echo' | 'animus'
  on: boolean
  src: string
  tip: string
  onExtra?: (field: 'echo' | 'animus', on: boolean) => void
}) {
  const img = <img src={src} width={20} height={20} alt="" />
  if (onExtra)
    return (
      <button
        type="button"
        className={`slot-badge slot-badge-${field}`}
        aria-pressed={on}
        aria-label={tip}
        title={tip}
        onClick={(e) => {
          e.stopPropagation()
          onExtra(field, !on)
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {img}
      </button>
    )
  if (!on) return null
  return (
    <span className={`slot-badge slot-badge-${field}`} role="img" aria-label={tip} title={tip}>
      {img}
    </span>
  )
}

/** A row's step for the Step filter: 'none' (not started), 'unknown', or the step number. */
function stepKey(r: Row): string {
  if (!r.owned) return 'none'
  return r.step == null ? 'unknown' : String(r.step)
}

function subtitle(metric: Metric, e: AnyEntry, catalog: Catalog): string | null {
  switch (metric) {
    case 'achievement': {
      const a = e as AchievementEntry
      return [a.points != null ? t('cat.pts', { n: a.points }) : null, a.description].filter(Boolean).join(' · ') || null
    }
    case 'bestiary': {
      const b = e as BestiaryEntry
      return [b.class, b.difficulty].filter(Boolean).join(' · ') || null
    }
    case 'bosstiary':
      return (e as BosstiaryEntry).class
    case 'quest': {
      const q = e as QuestEntry
      return [q.premium ? t('plan.premium') : q.premium === false ? t('cat.free') : null, q.level ? t('cat.levelPlus', { level: q.level }) : null]
        .filter(Boolean)
        .join(' · ') || null
    }
    case 'outfit': {
      const o = e as OutfitEntry
      // The row's rarity is with the addons; also give the share for the outfit alone.
      return o.addonRule === 'none' || o.holders == null
        ? t('cat.noAddons')
        : `${t('cat.outfit')} ${formatPct(holderPct(catalog, 'outfit', o))}`
    }
    default:
      return null
  }
}
