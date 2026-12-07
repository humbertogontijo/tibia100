/**
 * The one way to browse and edit a category: the full catalog as a searchable checklist (or a
 * sprite grid for outfits/mounts), with rarity on every row. Used by the character page
 * (editable), shared characters (read-only) and Explore (no character).
 */
import { useDeferredValue, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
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
  type MountEntry,
  type OutfitEntry,
  type QuestEntry,
} from '../data/catalog'
import { addedAt, type Character, type Sex } from '../data/characters'
import { byRarity, completeAddons, outfitComplete, outfitFullPct } from '../lib/insights'
import { formatPct, tierOf, TIERS, TIER_LABEL, type Tier } from '../lib/rarity'
import { creatureSprites, mountSprite, outfitSprite } from '../lib/sprites'
import { EntryDetailsDialog } from './EntryDetails'
import { IconSearch } from './icons'
import { CheckButton, RarityCell, Segmented, Sprite, StepBar, TierBadge } from './ui'
import { fmt, fmtDate, labels, t, useLang, useT } from '../i18n'

type Ownership = 'all' | 'owned' | 'missing'
type Sort = 'rarest' | 'common' | 'name' | 'recent'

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
}

export function CategoryPanel({
  catalog,
  metric,
  character,
  editable = false,
  onToggle,
  onOutfit,
  onStep,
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
  actions?: ReactNode
  explore?: boolean
}) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [ownership, setOwnership] = useState<Ownership>('all')
  const [sort, setSort] = useState<Sort>('rarest')
  const [facet, setFacet] = useState<string | null>(null)
  const [tier, setTier] = useState<Tier | null>(null)
  /** Bestiary / bosstiary: '' any, 'none' not started, 'unknown', or a step number. */
  const [stepFilter, setStepFilter] = useState('')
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

  const rows: Row[] = useMemo(
    () =>
      (catalog[metric] as AnyEntry[]).map((entry) => {
        const has = owned.has(entry.key)
        const addons = owned.get(entry.key)
        const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
        const pct = outfit ? outfitFullPct(catalog, outfit) : holderPct(catalog, metric, entry)
        if (isCreatureMetric(metric)) {
          const step = has && addons! >= 0 ? addons : undefined
          return { entry, pct, owned: has, complete: step === STEP_MAX[metric], step }
        }
        const complete = has && (!outfit || outfitComplete(outfit, addons))
        return { entry, pct, owned: has, complete, addons }
      }),
    [catalog, metric, owned],
  )

  const facets = useMemo(() => {
    const counts = new Map<string, number>()
    for (const r of rows) {
      const f = facetOf(metric, r.entry)
      if (f) counts.set(f, (counts.get(f) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f)
    // `lang`: achievement categories are translated.
  }, [rows, metric, lang])

  const ownedCount = rows.filter((r) => r.owned).length
  // Outfits without all their addons still count as missing.
  const missingCount = rows.filter((r) => !r.complete).length

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    const list = rows.filter((r) => {
      if (ownership === 'owned' && !r.owned) return false
      if (ownership === 'missing' && r.complete) return false
      if (facet && facetOf(metric, r.entry) !== facet) return false
      if (tier && tierOf(r.pct) !== tier) return false
      if (stepFilter && stepKey(r) !== stepFilter) return false
      if (q) {
        const hay =
          metric === 'achievement'
            ? `${r.entry.name} ${(r.entry as AchievementEntry).description ?? ''}`
            : r.entry.name
        if (!hay.toLowerCase().includes(q)) return false
      }
      return true
    })
    if (sort === 'recent' && character) {
      // Owned first, newest addition first; the rest by rarity.
      const when = new Map(list.filter((r) => r.owned).map((r) => [r.entry.key, addedAt(character, metric, r.entry.key)]))
      list.sort((a, b) => {
        if (a.owned !== b.owned) return a.owned ? -1 : 1
        if (a.owned) return when.get(b.entry.key)! - when.get(a.entry.key)! || byRarity(a, b)
        return byRarity(a, b)
      })
    } else if (sort === 'name') list.sort((a, b) => a.entry.name.localeCompare(b.entry.name))
    else if (sort === 'rarest') list.sort(byRarity)
    else list.sort((a, b) => -byRarity(a, b))
    return list
  }, [rows, deferredQuery, ownership, facet, tier, stepFilter, sort, metric, character])

  const shown = visible.slice(0, limit)
  const filtered = Boolean(query.trim()) || ownership !== 'all' || tier != null || facet != null || stepFilter !== ''
  const creatureMetric = isCreatureMetric(metric) ? metric : null
  const stepCounts = useMemo(() => {
    const out = new Map<string, number>()
    for (const r of rows) out.set(stepKey(r), (out.get(stepKey(r)) ?? 0) + 1)
    return out
  }, [rows])
  const tierCounts = useMemo(() => {
    const out: Partial<Record<Tier, number>> = {}
    for (const r of rows) {
      const t = tierOf(r.pct)
      out[t] = (out[t] ?? 0) + 1
    }
    return out
  }, [rows])
  const countLabel = (
    <span className="filters-count muted small num">
      {fmt(visible.length)} {visible.length === 1 ? METRIC_SINGULAR[metric] : METRIC_LABEL[metric].toLowerCase()}
    </span>
  )
  const grid = metric === 'outfit' || metric === 'mount'
  const sex: Sex = character?.sex ?? 'male'

  return (
    <div>
      <div className="filters">
        <div className="filters-top">
          <label className="search">
            <IconSearch />
            <span className="sr-only">{t('cat.search', { what: METRIC_LABEL[metric] })}</span>
            <input
              className="input"
              type="search"
              placeholder={t('cat.searchN', { n: catalog[metric].length, what: METRIC_LABEL[metric].toLowerCase() })}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(PAGE)
              }}
            />
          </label>
          {actions}
        </div>
        {character && (
          <div className="filters-show">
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
            {countLabel}
          </div>
        )}
        <div className="filters-bar">
          <label className="filter-select">
            <span>{t('filter.rarity')}</span>
            <select
              className="select"
              value={tier ?? ''}
              onChange={(e) => {
                setTier((e.target.value || null) as Tier | null)
                setLimit(PAGE)
              }}
            >
              <option value="">{t('filter.any')}</option>
              {TIERS.map((x) => (
                <option key={x} value={x} disabled={!tierCounts[x]}>
                  {TIER_LABEL[x]} ({tierCounts[x] ?? 0})
                </option>
              ))}
            </select>
          </label>
          {creatureMetric && character && (
            <label className="filter-select">
              <span>{t('cat.step')}</span>
              <select
                className="select"
                value={stepFilter}
                onChange={(e) => {
                  setStepFilter(e.target.value)
                  setLimit(PAGE)
                }}
              >
                <option value="">{t('filter.any')}</option>
                {[...STEP_LABEL[creatureMetric].keys()].reverse().map((st) => (
                  <option key={st} value={String(st)} disabled={!stepCounts.get(String(st))}>
                    {STEP_LABEL[creatureMetric][st]} ({stepCounts.get(String(st)) ?? 0})
                  </option>
                ))}
                {stepCounts.get('unknown') ? (
                  <option value="unknown">
                    {t('cat.stepUnknown')} ({stepCounts.get('unknown')})
                  </option>
                ) : null}
                <option value="none">
                  {t('cat.notStarted')} ({stepCounts.get('none') ?? 0})
                </option>
              </select>
            </label>
          )}
          {facets.length > 1 && (
            <label className="filter-select">
              <span>{FACET_LABEL[metric]}</span>
              <select
                className="select"
                value={facet ?? ''}
                onChange={(e) => {
                  setFacet(e.target.value || null)
                  setLimit(PAGE)
                }}
              >
                <option value="">{t('filter.all')}</option>
                {facets.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="filter-select">
            <span>{t('planner.sort')}</span>
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="rarest">{t('filter.rarest')}</option>
              <option value="common">{t('filter.common')}</option>
              <option value="name">{t('filter.az')}</option>
              {character && <option value="recent">{t('cat.recent')}</option>}
            </select>
          </label>
          {filtered && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setQuery('')
                setOwnership('all')
                setTier(null)
                setFacet(null)
                setStepFilter('')
                setLimit(PAGE)
              }}
            >
              {t('cat.clear')}
            </button>
          )}
          {!character && countLabel}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="list">
          <div className="empty">
            <h3>{t('cat.nothingHere')}</h3>
            <p>
              {ownership === 'owned' && !query
                ? editable
                  ? t('cat.noneMarked', { what: METRIC_LABEL[metric].toLowerCase() })
                  : t('cat.noneRecorded', { what: METRIC_LABEL[metric].toLowerCase() })
                : t('cat.noMatches')}
            </p>
          </div>
        </div>
      ) : grid ? (
        <div className="sprite-grid">
          {shown.map((r) =>
            metric === 'outfit' ? (
              <OutfitCard
                key={r.entry.key}
                catalog={catalog}
                row={r}
                sex={sex}
                editable={editable}
                onChange={(addons) => onOutfit?.(r.entry.key, addons)}
                onOpen={onOpen}
              />
            ) : (
              <MountCard
                key={r.entry.key}
                row={r}
                editable={editable}
                onToggle={() => onToggle?.(r.entry.key, !r.owned)}
                onOpen={onOpen}
              />
            ),
          )}
        </div>
      ) : (
        <div className="list" role="list">
          {shown.map((r, i) => (
            <EntryRow
              key={r.entry.key}
              metric={metric}
              row={r}
              rank={explore && (sort === 'rarest' || sort === 'common') ? i + 1 : undefined}
              added={
                sort === 'recent' && character && r.owned
                  ? addedFmt(addedAt(character, metric, r.entry.key))
                  : undefined
              }
              showOwned={Boolean(character)}
              editable={editable}
              onToggle={() => onToggle?.(r.entry.key, !r.owned)}
              onStep={(step) => onStep?.(r.entry.key, step)}
              onOpen={onOpen}
              showCount
            />
          ))}
        </div>
      )}
      {visible.length > shown.length && (
        <div className="list-more">
          <button type="button" className="btn btn-sm" onClick={() => setLimit((l) => l + PAGE * 2)}>
            {t('planner.showMore', { n: visible.length - shown.length })}
          </button>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>
        {editable
          ? t('cat.editHint')
          : t('cat.viewHint')}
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
  onToggle,
  onStep,
  onOpen,
  showCount,
  added,
}: {
  metric: Metric
  row: Row
  rank?: number
  /** "Added …" label (Recently added sort). */
  added?: string
  /** A character is shown: mention ownership on ranked (explore) rows. */
  showOwned: boolean
  editable: boolean
  onToggle: () => void
  onStep?: (step: number | null) => void
  onOpen?: (entry: AnyEntry) => void
  showCount?: boolean
}) {
  const { entry, pct, owned } = row
  const t = useT()
  const creature = isCreatureMetric(metric) ? metric : null
  const tier = tierOf(pct)
  const sub = subtitle(metric, entry)
  const activate = onOpen ? () => onOpen(entry) : null
  const interactive = activate != null
  const lead = rank != null || editable
  return (
    <div
      role="listitem"
      className={`entry tier-${tier}${owned ? ' owned' : ''}${interactive ? '' : ' readonly'}${rank ? ' explore-row' : ''}${lead ? '' : ' no-lead'}`}
      onClick={activate ?? undefined}
      onKeyDown={
        activate
          ? (e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault()
                activate()
              }
            }
          : undefined
      }
      tabIndex={interactive ? 0 : undefined}
      aria-haspopup={interactive ? 'dialog' : undefined}
      title={metric === 'achievement' ? (entry as AchievementEntry).spoiler : undefined}
    >
      {rank != null ? (
        <span className="rank">{rank}</span>
      ) : editable ? (
        <CheckButton on={owned} label={t('cat.iHave', { name: entry.name })} onToggle={onToggle} />
      ) : null}
      <div style={{ minWidth: 0 }}>
        <div className="title">
          {(metric === 'bestiary' || metric === 'bosstiary') && (
            <span className="thumb">
              <Sprite src={creatureSprites(entry)} alt={entry.name} />
            </span>
          )}
          <span className="nm">{entry.name}</span>
          {metric === 'achievement' && (entry as AchievementEntry).grade != null && (
            <span className="grade" aria-label={t('cat.grade', { n: (entry as AchievementEntry).grade! })}>
              {'◆'.repeat((entry as AchievementEntry).grade!)}
            </span>
          )}
          {metric === 'achievement' && (entry as AchievementEntry).secret && <span className="secret">{t('plan.secret')}</span>}
          {tier !== 'common' && <TierBadge tier={tier} />}
        </div>
        {(sub || added || (showOwned && rank != null && owned)) && (
          <div className="desc">
            {added && (
              <b className="added-tag">
                {t('cat.added', { date: added })}
                {sub ? ' · ' : ''}
              </b>
            )}
            {sub}
            {showOwned && rank != null && owned && (
              <b style={{ color: 'var(--ok)' }}>
                {sub ? ' · ' : ''}
                {t('cat.youHave')}
              </b>
            )}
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
      </div>
      <RarityCell pct={pct} count={showCount ? entry.holders : undefined} />
    </div>
  )
}

/** A row's step for the Step filter: 'none' (not started), 'unknown', or the step number. */
function stepKey(r: Row): string {
  if (!r.owned) return 'none'
  return r.step == null ? 'unknown' : String(r.step)
}

function subtitle(metric: Metric, e: AnyEntry): string | null {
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
    default:
      return null
  }
}

function OutfitCard({
  catalog,
  row,
  sex,
  editable,
  onChange,
  onOpen,
}: {
  catalog: Catalog
  row: Row
  sex: Sex
  editable: boolean
  onChange: (addons: number | null) => void
  onOpen?: (entry: AnyEntry) => void
}) {
  const o = row.entry as OutfitEntry
  const t = useT()
  const look = sex === 'female' ? (o.female ?? o.male) : (o.male ?? o.female)
  const addons = row.addons ?? 0
  const tier = tierOf(row.pct)
  // Only one Yalaharian addon can be had: picking one replaces the other.
  const toggleAddon = (bit: number) => onChange(o.addonRule === 'one' ? (addons & bit ? 0 : bit) : addons ^ bit)
  const hasAddons = o.addonRule !== 'none'
  return (
    <div
      {...cardProps(
        `sprite-card tier-${tier}${row.owned ? ' owned' : ''}`,
        editable,
        row.owned,
        onOpen ? () => onOpen(o) : null,
      )}
    >
      {editable && (
        <CheckButton on={row.owned} label={t('cat.iHave', { name: o.name })} onToggle={() => onChange(row.owned ? null : 0)} />
      )}
      {o.type === 'Special' && <span className="store-tag">{t('cat.special')}</span>}
      <div className="art">
        <Sprite src={outfitSprite(look, row.owned ? addons : completeAddons(o))} alt={o.name} />
      </div>
      <div className="nm">{o.name}</div>
      <TierBadge pct={row.pct} />
      <div
        className="muted small num"
        title={
          hasAddons
            ? o.addonRule === 'one'
              ? t('cat.shareOneAddon')
              : t('cat.shareBoth')
            : t('cat.shareOutfit')
        }
      >
        {o.holders == null ? (
          t('ui.noneSeen')
        ) : hasAddons ? (
          <>
            {o.addonRule === 'one' ? t('cat.addon') : t('cat.full')} {formatPct(row.pct)} · {t('cat.outfit')}{' '}
            {formatPct(holderPct(catalog, 'outfit', o))}
          </>
        ) : (
          <>
            {formatPct(row.pct)} · {t('cat.noAddons')}
          </>
        )}
      </div>
      {editable && row.owned && hasAddons && (
        <div className="addon-pips" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="pip" aria-pressed={(addons & 1) > 0} onClick={() => toggleAddon(1)}>
            {t('cat.addonN', { n: 1 })}
          </button>
          <button type="button" className="pip" aria-pressed={(addons & 2) > 0} onClick={() => toggleAddon(2)}>
            {t('cat.addonN', { n: 2 })}
          </button>
        </div>
      )}
      {!editable && row.owned && hasAddons && (
        <div className={`small ${row.complete ? 'muted' : 'incomplete'}`}>
          {addons === 3 ? t('cat.fullAddons') : addons ? t('cat.addonN', { n: addons }) : t('cat.noAddonsCap')}
          {row.complete && addons !== 3 ? ` ${t('cat.completeParen')}` : ''}
        </div>
      )}
    </div>
  )
}

/** Click/keyboard props for a sprite card: clicking opens its details. */
function cardProps(className: string, _editable: boolean, _owned: boolean, activate: (() => void) | null) {
  return {
    className: `${className}${activate ? '' : ' readonly'}`,
    onClick: activate ?? undefined,
    role: activate ? 'button' : undefined,
    'aria-haspopup': activate ? ('dialog' as const) : undefined,
    tabIndex: activate ? 0 : undefined,
    onKeyDown: activate
      ? (e: KeyboardEvent) => {
          if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) {
            e.preventDefault()
            activate()
          }
        }
      : undefined,
  }
}

function MountCard({
  row,
  editable,
  onToggle,
  onOpen,
}: {
  row: Row
  editable: boolean
  onToggle: () => void
  onOpen?: (entry: AnyEntry) => void
}) {
  const m = row.entry as MountEntry
  const t = useT()
  const tier = tierOf(row.pct)
  return (
    <div
      {...cardProps(
        `sprite-card tier-${tier}${row.owned ? ' owned' : ''}`,
        editable,
        row.owned,
        onOpen ? () => onOpen(m) : null,
      )}
    >
      {editable && <CheckButton on={row.owned} label={t('cat.iHave', { name: m.name })} onToggle={onToggle} />}
      <div className="art">
        <Sprite src={mountSprite(m.ids[0] ?? m.key)} alt={m.name} />
      </div>
      <div className="nm">{m.name}</div>
      <TierBadge pct={row.pct} />
      <div className="muted small num">{row.pct == null ? t('ui.noneSeen') : formatPct(row.pct)}</div>
    </div>
  )
}
