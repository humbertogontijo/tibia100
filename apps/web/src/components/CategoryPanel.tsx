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
import type { Character, Sex } from '../data/characters'
import { byRarity, outfitPct } from '../lib/insights'
import { formatPct, tierOf, TIERS, TIER_LABEL, type Tier } from '../lib/rarity'
import { creatureSprite, mountSprite, outfitSprite } from '../lib/sprites'
import { EntryDetailsDialog } from './EntryDetails'
import { IconSearch } from './icons'
import { Check, RarityCell, Segmented, Sprite, TierBadge } from './ui'

type Ownership = 'all' | 'owned' | 'missing'
type Sort = 'rarest' | 'common' | 'name'

const PAGE = 120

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
    case 'outfit': {
      const t = (e as OutfitEntry).type
      return t === 'Special' ? 'Store & special' : t
    }
    case 'mount':
      return (e as MountEntry).store ? 'Store' : 'Earned in game'
    default:
      return null
  }
}

type Row = { entry: AnyEntry; pct: number | null; owned: boolean; addons?: number }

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
  // Read-only views (Explore, shared characters) open entry details; editable ones toggle.
  const onOpen = editable ? undefined : (entry: AnyEntry) => setOpened(entry)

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
        const pct =
          metric === 'outfit'
            ? outfitPct(catalog, entry as OutfitEntry, has ? addons : undefined)
            : holderPct(catalog, metric, entry)
        return { entry, pct, owned: has, addons }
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

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    const list = rows.filter((r) => {
      if (ownership === 'owned' && !r.owned) return false
      if (ownership === 'missing' && r.owned) return false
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
    if (sort === 'name') list.sort((a, b) => a.entry.name.localeCompare(b.entry.name))
    else if (sort === 'rarest') list.sort(byRarity)
    else list.sort((a, b) => -byRarity(a, b))
    return list
  }, [rows, deferredQuery, ownership, facet, tier, sort, metric])

  const shown = visible.slice(0, limit)
  const grid = metric === 'outfit' || metric === 'mount'
  const sex: Sex = character?.sex ?? 'male'

  return (
    <div>
      <div className="toolbar">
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
                    Missing<span className="count">{rows.length - ownedCount}</span>
                  </>
                ),
              },
            ]}
          />
        )}
        <select
          className="select"
          style={{ width: 'auto' }}
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          aria-label="Sort"
        >
          <option value="rarest">Rarest first</option>
          <option value="common">Most common first</option>
          <option value="name">A–Z</option>
        </select>
        {actions}
      </div>

      {(facets.length > 1 || explore) && (
        <div className="chips filter-row" role="group" aria-label="Filter">
          {explore &&
            TIERS.map((t) => (
              <button
                key={t}
                type="button"
                className={`chip tier-${t}`}
                aria-pressed={tier === t}
                onClick={() => setTier(tier === t ? null : t)}
              >
                <span className="badge" style={{ height: 'auto', padding: 0, border: 0, background: 'none' }}>
                  {TIER_LABEL[t]}
                </span>
              </button>
            ))}
          {facets.length > 1 &&
            facets.map((f) => (
              <button key={f} type="button" className="chip" aria-pressed={facet === f} onClick={() => setFacet(facet === f ? null : f)}>
                {f}
              </button>
            ))}
        </div>
      )}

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
              rank={explore && sort !== 'name' ? i + 1 : undefined}
              showCheck={Boolean(character)}
              editable={editable}
              onToggle={() => onToggle?.(r.entry.key, !r.owned)}
              onOpen={onOpen}
              showCount={explore}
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
        {visible.length.toLocaleString()} {visible.length === 1 ? METRIC_SINGULAR[metric] : METRIC_LABEL[metric].toLowerCase()}
        {editable && ' · Click any row to mark it as yours. Changes save automatically.'}
        {onOpen && ' · Click any entry for details and characters that have it.'}
      </p>
      <EntryDetailsDialog catalog={catalog} metric={metric} entry={opened} onClose={() => setOpened(null)} />
    </div>
  )
}

function EntryRow({
  metric,
  row,
  rank,
  showCheck,
  editable,
  onToggle,
  onOpen,
  showCount,
}: {
  metric: Metric
  row: Row
  rank?: number
  showCheck: boolean
  editable: boolean
  onToggle: () => void
  onOpen?: (entry: AnyEntry) => void
  showCount?: boolean
}) {
  const { entry, pct, owned } = row
  const tier = tierOf(pct)
  const sub = subtitle(metric, entry)
  const activate = editable ? onToggle : onOpen ? () => onOpen(entry) : null
  const interactive = activate != null
  return (
    <div
      role="listitem"
      className={`entry tier-${tier}${owned ? ' owned' : ''}${interactive ? '' : ' readonly'}${rank ? ' explore-row' : ''}`}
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
      aria-checked={editable ? owned : undefined}
      aria-haspopup={!editable && interactive ? 'dialog' : undefined}
      title={metric === 'achievement' ? (entry as AchievementEntry).spoiler : undefined}
    >
      {rank != null ? (
        <span className="rank">{rank}</span>
      ) : showCheck ? (
        <Check on={owned} />
      ) : (
        <span />
      )}
      <div style={{ minWidth: 0 }}>
        <div className="title">
          {(metric === 'bestiary' || metric === 'bosstiary') && (
            <img className="thumb" src={creatureSprite(entry.name)} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          )}
          <span className="nm">{entry.name}</span>
          {metric === 'achievement' && (entry as AchievementEntry).grade != null && (
            <span className="grade" aria-label={`Grade ${(entry as AchievementEntry).grade}`}>
              {'◆'.repeat((entry as AchievementEntry).grade!)}
            </span>
          )}
          {metric === 'achievement' && (entry as AchievementEntry).secret && <span className="secret">Secret</span>}
          {tier !== 'common' && tier !== 'unknown' && <TierBadge tier={tier} />}
        </div>
        {(sub || (showCheck && rank != null && owned)) && (
          <div className="desc">
            {sub}
            {showCheck && rank != null && owned && <b style={{ color: 'var(--ok)' }}>{sub ? ' · ' : ''}You have this</b>}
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
  const fullPct = outfitPct(catalog, o, 3)
  const toggleAddon = (bit: number) => onChange(addons ^ bit)
  return (
    <div
      {...cardProps(
        `sprite-card tier-${tier}${row.owned ? ' owned' : ''}`,
        editable,
        row.owned,
        editable ? () => onChange(row.owned ? null : 0) : onOpen ? () => onOpen(o) : null,
      )}
    >
      {editable && <Check on={row.owned} />}
      {o.type === 'Special' && <span className="store-tag">Special</span>}
      <div className="art">
        <Sprite src={outfitSprite(look, row.owned ? addons : 3)} alt={o.name} />
      </div>
      <div className="nm">{o.name}</div>
      <TierBadge pct={row.pct} />
      <div className="muted small num" title="Share of characters that own it / have both addons">
        {formatPct(holderPct(catalog, 'outfit', o))} · full {formatPct(fullPct)}
      </div>
      {editable && row.owned && (
        <div className="addon-pips" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="pip" aria-pressed={(addons & 1) > 0} onClick={() => toggleAddon(1)}>
            Addon 1
          </button>
          <button type="button" className="pip" aria-pressed={(addons & 2) > 0} onClick={() => toggleAddon(2)}>
            Addon 2
          </button>
        </div>
      )}
      {!editable && row.owned && (
        <div className="muted small">{addons === 3 ? 'Full addons' : addons ? `Addon ${addons}` : 'No addons'}</div>
      )}
    </div>
  )
}

/** Click/keyboard props for a sprite card that either toggles ownership or opens details. */
function cardProps(className: string, editable: boolean, owned: boolean, activate: (() => void) | null) {
  return {
    className: `${className}${activate ? '' : ' readonly'}`,
    onClick: activate ?? undefined,
    role: editable ? 'checkbox' : activate ? 'button' : undefined,
    'aria-checked': editable ? owned : undefined,
    'aria-haspopup': !editable && activate ? ('dialog' as const) : undefined,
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
        editable ? onToggle : onOpen ? () => onOpen(m) : null,
      )}
    >
      {editable && <Check on={row.owned} />}
      {m.store && <span className="store-tag">Store</span>}
      <div className="art">
        <Sprite src={mountSprite(m.ids[0] ?? m.key)} alt={m.name} />
      </div>
      <div className="nm">{m.name}</div>
      <TierBadge pct={row.pct} />
      <div className="muted small num">{row.pct == null ? 'Not tracked' : formatPct(row.pct)}</div>
    </div>
  )
}
