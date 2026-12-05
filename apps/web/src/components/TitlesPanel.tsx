import { useMemo, useState } from 'react'
import { animusPct, normalizeLookup, titlePct, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { bestiaryDone, likelyTitles, titleName } from '../lib/completion'
import { echoPointsFor } from '@tibia100/shared/completion'
import { formatPct, tierOf, TIERS, TIER_LABEL, type Tier } from '../lib/rarity'
import { creatureSprites } from '../lib/sprites'
import { openRowProps, useOpenEntry } from './EntryDetails'
import { IconSearch } from './icons'
import { Check, CheckButton, Segmented, Sprite, TierBadge } from './ui'

export type ExtraKind = 'titles' | 'echo' | 'animus'
type Filter = 'all' | 'have' | 'missing'
type Sort = 'rarest' | 'common' | 'name'

const PAGE = 120

/**
 * Titles, Echo Wardens or Animus Masteries: lists the player ticks by hand (titles their data
 * already proves are flagged). Rarity comes from Char Bazaar characters; auctions don't show Echo
 * Wardens, so those have none. Without a character (Explore) it's a rarity ranking.
 */
export function TitlesPanel({
  catalog,
  kind,
  character,
  editable = false,
  onToggle,
}: {
  catalog: Catalog
  kind: ExtraKind
  character?: Character
  editable?: boolean
  onToggle?: (key: string, on: boolean) => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>(character ? 'name' : 'rarest')
  const [tier, setTier] = useState<Tier | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const owned = new Set((kind === 'titles' ? character?.title : kind === 'animus' ? character?.animus : character?.echo) ?? [])
  const likely = useMemo(() => new Set(character ? likelyTitles(catalog, character) : []), [catalog, character])
  const q = normalizeLookup(query)
  const openEntry = useOpenEntry()
  const sex = { sex: character?.sex ?? 'male' }

  const rows =
    kind === 'titles'
      ? catalog.title.map((t) => ({
          key: t.key,
          name: titleName(t, sex),
          on: owned.has(t.key),
          text: t.description ?? t.notes ?? '',
          tags: [t.permanent ? null : 'Can be lost', likely.has(t.key) && !owned.has(t.key) ? 'Likely yours' : null],
          gain: null as number | null,
          pct: titlePct(catalog, t),
          sprite: null as string[] | null,
        }))
      : kind === 'animus'
        ? catalog.bestiary.map((e) => ({
            key: e.key,
            name: e.name,
            on: owned.has(e.key),
            text: `${e.difficulty}${e.rare ? ', very rare' : ''}${character && bestiaryDone(character, e.key) ? ' · entry complete' : ''}`,
            tags: [null, null] as (string | null)[],
            gain: null as number | null,
            pct: animusPct(catalog, e),
            sprite: creatureSprites(e),
          }))
        : catalog.bestiary
            .filter((e) => echoPointsFor(e.difficulty) > 0)
            .map((e) => ({
              key: e.key,
              name: e.name,
              on: owned.has(e.key),
              text: `${e.difficulty}${character && bestiaryDone(character, e.key) ? ' · entry complete' : ''}`,
              tags: [null, null] as (string | null)[],
              gain: echoPointsFor(e.difficulty) as number | null,
              pct: null as number | null,
              sprite: creatureSprites(e),
            }))
  const rated = kind !== 'echo'
  const visible = rows
    .filter(
      (r) =>
        (filter === 'all' || (filter === 'have') === r.on) &&
        (!tier || tierOf(r.pct) === tier) &&
        (!q || normalizeLookup(r.name).includes(q) || normalizeLookup(r.text).includes(q)),
    )
    .sort((a, b) => {
      // "Likely yours" titles first: they're the quickest wins.
      const lead = Number(b.tags[1] != null) - Number(a.tags[1] != null)
      if (lead) return lead
      if (rated && sort !== 'name') {
        const d = (a.pct ?? 0) - (b.pct ?? 0)
        if (d) return sort === 'rarest' ? d : -d
      }
      return a.name.localeCompare(b.name)
    })
  const have = rows.filter((r) => r.on).length
  const tierCounts: Partial<Record<Tier, number>> = {}
  for (const r of rows) tierCounts[tierOf(r.pct)] = (tierCounts[tierOf(r.pct)] ?? 0) + 1
  const ranked = !character && rated && sort !== 'name'

  const countLabel = (
    <span className="filters-count muted small num">
      {visible.length.toLocaleString()} {kind === 'titles' ? (visible.length === 1 ? 'title' : 'titles') : visible.length === 1 ? 'creature' : 'creatures'}
    </span>
  )

  return (
    <div className="stack gap-12">
      <div className="filters">
        <div className="filters-top">
          <label className="search">
            <IconSearch />
            <input
              className="input"
              type="search"
              placeholder={kind === 'titles' ? `Search ${rows.length} titles or how to get them` : `Search ${rows.length} creatures`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(PAGE)
              }}
            />
          </label>
        </div>
        {character && (
          <div className="filters-show">
            <Segmented
              label="Show"
              value={filter}
              onChange={(f) => {
                setFilter(f)
                setLimit(PAGE)
              }}
              options={[
                { value: 'all', label: 'All' },
                { value: 'have', label: `Have (${have})` },
                { value: 'missing', label: `Missing (${rows.length - have})` },
              ]}
            />
            {countLabel}
          </div>
        )}
        {rated ? (
          <div className="filters-bar">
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
            <label className="filter-select">
              <span>Sort</span>
              <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="rarest">Rarest first</option>
                <option value="common">Most common first</option>
                <option value="name">A–Z</option>
              </select>
            </label>
            {!character && countLabel}
          </div>
        ) : (
          !character && <div className="filters-bar">{countLabel}</div>
        )}
      </div>
      {kind === 'titles' && character?.profile?.titles != null && (
        <p className="small">
          Tibia.com shows <b>{character.profile.titles}</b> unlocked titles, and that number is what your score uses.
          Mark which ones they are{owned.size ? ` (${owned.size} so far)` : ''} so the plan knows what's still missing.
        </p>
      )}
      {character && !editable && (
        <p className="muted small">
          {kind === 'titles'
            ? 'Tibia.com shows how many titles a character has, not which. Tick the ones your character has (press Edit).'
            : kind === 'animus'
              ? 'An Animus Mastery drops from creatures whose bestiary entry is complete. Char Bazaar snapshots fill these in; tick new ones (press Edit).'
              : 'Defeating a creature’s first Echo Warden gives bonus charm points. Nothing public records them, so tick the ones you have (press Edit). No rarity: auctions don’t show them.'}
        </p>
      )}
      <ul className="plan-list card">
        {visible.slice(0, limit).map((r, i) => (
          <li
            key={r.key}
            className="plan-row"
            {...openRowProps(openEntry && kind !== 'titles' ? () => openEntry({ metric: 'bestiary', key: r.key }) : null)}
          >
            {ranked && <span className="rank num muted">{i + 1}</span>}
            {character &&
              (editable ? (
                <CheckButton on={r.on} label={r.name} onToggle={() => onToggle?.(r.key, !r.on)} />
              ) : (
                <Check on={r.on} />
              ))}
            {r.sprite && (
              <span className="plan-sprite">
                <Sprite src={r.sprite} alt={r.name} />
              </span>
            )}
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="plan-name">
                <b>{r.name}</b>
                {rated && <TierBadge pct={r.pct} />}
                {r.tags.map(
                  (t) =>
                    t && (
                      <span key={t} className={t === 'Likely yours' ? 'tag tag-ok' : 'tag'}>
                        {t}
                      </span>
                    ),
                )}
              </div>
              <div className="plan-meta">
                {r.text}
                {rated && ` · ${r.pct == null ? 'none seen' : `${formatPct(r.pct)} of characters`}`}
              </div>
            </div>
            {r.gain != null && (
              <span className={r.on ? 'gain gain-have' : 'gain'} title="Charm points">
                {r.on ? '' : '+'}
                {r.gain}
              </span>
            )}
          </li>
        ))}
        {!visible.length && <li className="plan-row muted">Nothing matches.</li>}
      </ul>
      {visible.length > limit && (
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'center' }} onClick={() => setLimit((l) => l + PAGE * 2)}>
          Show more ({(visible.length - limit).toLocaleString()} left)
        </button>
      )}
    </div>
  )
}
