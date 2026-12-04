/**
 * The one way to browse and edit a category: the full catalog as a searchable checklist (or a
 * sprite grid for outfits/mounts), with rarity on every row. Used by the character page
 * (editable), shared characters (read-only) and Explore (no character).
 */
import { useDeferredValue, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  holderPct,
  METRIC_LABEL,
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
import { byRarity, outfitComplete, outfitFullPct } from '../lib/insights'
import { formatPct, tierOf, TIERS, TIER_LABEL, type Tier } from '../lib/rarity'
import { creatureSprites, mountSprite, outfitSprite } from '../lib/sprites'
import { EntryDetailsDialog } from './EntryDetails'
import { IconSearch } from './icons'
import { CheckButton, RarityCell, Segmented, Sprite, TierBadge } from './ui'

type Ownership = 'all' | 'owned' | 'missing'
type Sort = 'rarest' | 'common' | 'name' | 'recent'

const PAGE = 120

const addedFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const ACH_CATEGORY_LABEL: Record<string, string> = {
  quest: 'Quests',
  misc: 'Misc',
  bestiary: 'Bestiary',
  outfits: 'Outfits',
  mounts: 'Mounts',
  hive: 'Hive',
  world_change: 'World changes',
  mini_world_change: 'Mini world changes',
  bigfoots_burden: "Bigfoot's Burden",
  raid: 'Raids',
  world_task: 'World tasks',
  cyclopedia_map: 'Map',
  paw_and_fur: 'Paw and Fur',
  weapon_proficiency: 'Proficiency',
  umbral: 'Umbral',
}

function facetOf(metric: Metric, e: AnyEntry): string | null {
  switch (metric) {
    case 'achievement':
      return ACH_CATEGORY_LABEL[(e as AchievementEntry).category] ?? 'Misc'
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

const FACET_LABEL: Record<Metric, string> = {
  achievement: 'Category',
  bestiary: 'Class',
  bosstiary: 'Class',
  quest: 'Type',
  outfit: 'Type',
  mount: 'Type',
}

/** `pct`: the entry's rarity (outfits: complete, i.e. with their addons). `complete`: owned and, for
 * outfits, with every addon it can have. */
type Row = { entry: AnyEntry; pct: number | null; owned: boolean; complete: boolean; addons?: number }

export function CategoryPanel({
  catalog,
  metric,
  character,
  editable = false,
  onToggle,
  onOutfit,
  actions,
  explore = false,
}: {
  catalog: Catalog
  metric: Metric
  character?: Character
  editable?: boolean
  onToggle?: (key: string, on: boolean) => void
  onOutfit?: (key: string, addons: number | null) => void
  actions?: ReactNode
  explore?: boolean
}) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [ownership, setOwnership] = useState<Ownership>('all')
  const [sort, setSort] = useState<Sort>('rarest')
  const [facet, setFacet] = useState<string | null>(null)
  const [tier, setTier] = useState<Tier | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [opened, setOpened] = useState<AnyEntry | null>(null)
  // Clicking an entry always opens its details; in edit mode the checkbox marks it.
  const onOpen = (entry: AnyEntry) => setOpened(entry)

  const owned = useMemo(() => {
    if (!character) return new Map<string, number>()
    if (metric === 'outfit') return new Map(Object.entries(character.outfit))
    return new Map(character[metric].map((k) => [k, 0]))
  }, [character, metric])

  const rows: Row[] = useMemo(
    () =>
      (catalog[metric] as AnyEntry[]).map((entry) => {
        const has = owned.has(entry.key)
        const addons = owned.get(entry.key)
        const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
        const pct = outfit ? outfitFullPct(catalog, outfit) : holderPct(catalog, metric, entry)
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
  }, [rows, metric])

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
  }, [rows, deferredQuery, ownership, facet, tier, sort, metric, character])

  const shown = visible.slice(0, limit)
  const filtered = Boolean(query.trim()) || ownership !== 'all' || tier != null || facet != null
  const tierCounts = useMemo(() => {
    const out: Partial<Record<Tier, number>> = {}
    for (const r of rows) {
      const t = tierOf(r.pct)
      out[t] = (out[t] ?? 0) + 1
    }
    return out
  }, [rows])
  const grid = metric === 'outfit' || metric === 'mount'
  const sex: Sex = character?.sex ?? 'male'

  return (
    <div>
      <div className="filters">
        <div className="filters-top">
          <label className="search">
            <IconSearch />
            <span className="sr-only">Search {METRIC_LABEL[metric]}</span>
            <input
              className="input"
              type="search"
              placeholder={`Search ${catalog[metric].length.toLocaleString()} ${METRIC_LABEL[metric].toLowerCase()}…`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(PAGE)
              }}
            />
          </label>
          {actions}
        </div>
        <div className="filters-bar">
          {character && (
            <Segmented
              label="Show"
              value={ownership}
              onChange={(v) => {
                setOwnership(v)
                setLimit(PAGE)
              }}
              options={[
                { value: 'all', label: 'All' },
                {
                  value: 'owned',
                  label: (
                    <>
                      {explore ? 'Has' : 'Mine'}
                      <span className="count">{ownedCount}</span>
                    </>
                  ),
                },
                {
                  value: 'missing',
                  label: (
                    <>
                      Missing<span className="count">{missingCount}</span>
                    </>
                  ),
                },
              ]}
            />
          )}
          <label className="filter-select">
            <span>Rarity</span>
            <select
              className="select"
              value={tier ?? ''}
              onChange={(e) => {
                setTier((e.target.value || null) as Tier | null)
                setLimit(PAGE)
              }}
            >
              <option value="">Any</option>
              {TIERS.map((t) => (
                <option key={t} value={t} disabled={!tierCounts[t]}>
                  {TIER_LABEL[t]} ({tierCounts[t] ?? 0})
                </option>
              ))}
            </select>
          </label>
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
                <option value="">All</option>
                {facets.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="filter-select">
            <span>Sort</span>
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="rarest">Rarest first</option>
              <option value="common">Most common first</option>
              <option value="name">A–Z</option>
              {character && <option value="recent">Recently added</option>}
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
                setLimit(PAGE)
              }}
            >
              Clear filters
            </button>
          )}
          <span className="filters-count muted small num">
            {visible.length.toLocaleString()} {visible.length === 1 ? METRIC_SINGULAR[metric] : METRIC_LABEL[metric].toLowerCase()}
          </span>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="list">
          <div className="empty">
            <h3>Nothing here</h3>
            <p>
              {ownership === 'owned' && !query
                ? editable
                  ? `No ${METRIC_LABEL[metric].toLowerCase()} marked yet. Switch to “All” and tick the ones you have.`
                  : `No ${METRIC_LABEL[metric].toLowerCase()} recorded.`
                : 'No matches for these filters.'}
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
                  ? addedFmt.format(addedAt(character, metric, r.entry.key))
                  : undefined
              }
              showOwned={Boolean(character)}
              editable={editable}
              onToggle={() => onToggle?.(r.entry.key, !r.owned)}
              onOpen={onOpen}
              showCount
            />
          ))}
        </div>
      )}
      {visible.length > shown.length && (
        <div className="list-more">
          <button type="button" className="btn btn-sm" onClick={() => setLimit((l) => l + PAGE * 2)}>
            Show more ({(visible.length - shown.length).toLocaleString()} left)
          </button>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>
        {editable
          ? 'Tick the boxes to mark what you have, then Apply. Click anything for details.'
          : 'Click anything for details and the characters that have it.'}
      </p>
      <EntryDetailsDialog
        catalog={catalog}
        metric={metric}
        entry={opened}
        onClose={() => setOpened(null)}
        owned={opened && character ? owned.has(opened.key) : undefined}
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
  onOpen?: (entry: AnyEntry) => void
  showCount?: boolean
}) {
  const { entry, pct, owned } = row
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
        <CheckButton on={owned} label={`I have ${entry.name}`} onToggle={onToggle} />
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
            <span className="grade" aria-label={`Grade ${(entry as AchievementEntry).grade}`}>
              {'◆'.repeat((entry as AchievementEntry).grade!)}
            </span>
          )}
          {metric === 'achievement' && (entry as AchievementEntry).secret && <span className="secret">Secret</span>}
          {tier !== 'common' && <TierBadge tier={tier} />}
        </div>
        {(sub || added || (showOwned && rank != null && owned)) && (
          <div className="desc">
            {added && <b className="added-tag">Added {added}{sub ? ' · ' : ''}</b>}
            {sub}
            {showOwned && rank != null && owned && <b style={{ color: 'var(--ok)' }}>{sub ? ' · ' : ''}You have this</b>}
          </div>
        )}
      </div>
      <RarityCell pct={pct} count={showCount ? entry.holders : undefined} />
    </div>
  )
}

function subtitle(metric: Metric, e: AnyEntry): string | null {
  switch (metric) {
    case 'achievement': {
      const a = e as AchievementEntry
      return [a.points != null ? `${a.points} pts` : null, a.description].filter(Boolean).join(' · ') || null
    }
    case 'bestiary': {
      const b = e as BestiaryEntry
      return [b.class, b.difficulty].filter(Boolean).join(' · ') || null
    }
    case 'bosstiary':
      return (e as BosstiaryEntry).class
    case 'quest': {
      const q = e as QuestEntry
      return [q.premium ? 'Premium' : q.premium === false ? 'Free' : null, q.level ? `Level ${q.level}+` : null]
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
      {editable && <CheckButton on={row.owned} label={`I have ${o.name}`} onToggle={() => onChange(row.owned ? null : 0)} />}
      {o.type === 'Special' && <span className="store-tag">Special</span>}
      <div className="art">
        <Sprite src={outfitSprite(look, row.owned ? addons : 3)} alt={o.name} />
      </div>
      <div className="nm">{o.name}</div>
      <TierBadge pct={row.pct} />
      <div
        className="muted small num"
        title={
          hasAddons
            ? `Share of characters with ${o.addonRule === 'one' ? 'an addon' : 'both addons'} / with the outfit`
            : 'Share of characters with the outfit'
        }
      >
        {o.holders == null ? (
          'None seen'
        ) : hasAddons ? (
          <>
            {o.addonRule === 'one' ? 'addon' : 'full'} {formatPct(row.pct)} · outfit {formatPct(holderPct(catalog, 'outfit', o))}
          </>
        ) : (
          <>{formatPct(row.pct)} · no addons</>
        )}
      </div>
      {editable && row.owned && hasAddons && (
        <div className="addon-pips" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="pip" aria-pressed={(addons & 1) > 0} onClick={() => toggleAddon(1)}>
            Addon 1
          </button>
          <button type="button" className="pip" aria-pressed={(addons & 2) > 0} onClick={() => toggleAddon(2)}>
            Addon 2
          </button>
        </div>
      )}
      {!editable && row.owned && hasAddons && (
        <div className={`small ${row.complete ? 'muted' : 'incomplete'}`}>
          {addons === 3 ? 'Full addons' : addons ? `Addon ${addons}` : 'No addons'}
          {row.complete && addons !== 3 ? ' (complete)' : ''}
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
      {editable && <CheckButton on={row.owned} label={`I have ${m.name}`} onToggle={onToggle} />}
      <div className="art">
        <Sprite src={mountSprite(m.ids[0] ?? m.key)} alt={m.name} />
      </div>
      <div className="nm">{m.name}</div>
      <TierBadge pct={row.pct} />
      <div className="muted small num">{row.pct == null ? 'None seen' : formatPct(row.pct)}</div>
    </div>
  )
}
