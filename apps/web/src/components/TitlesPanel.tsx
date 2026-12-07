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
import { tr, useT } from '../i18n'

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
  const t = useT()

  const rows =
    kind === 'titles'
      ? catalog.title.map((e) => ({
          key: e.key,
          name: titleName(e, sex),
          on: owned.has(e.key),
          text: e.description ?? e.notes ?? '',
          tags: [e.permanent ? null : t('plan.canBeLost'), likely.has(e.key) && !owned.has(e.key) ? t('planner.likelyYours') : null],
          gain: null as number | null,
          pct: titlePct(catalog, e),
          sprite: null as string[] | null,
        }))
      : kind === 'animus'
        ? catalog.bestiary.map((e) => ({
            key: e.key,
            name: e.name,
            on: owned.has(e.key),
            text: `${e.difficulty}${e.rare ? t('plan.veryRareSuffix') : ''}${character && bestiaryDone(character, e.key) ? ` · ${t('titles.entryComplete')}` : ''}`,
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
              text: `${e.difficulty}${character && bestiaryDone(character, e.key) ? ` · ${t('titles.entryComplete')}` : ''}`,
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
      {kind === 'titles' ? t('planner.titlesN', { n: visible.length }) : t('titles.creaturesN', { n: visible.length })}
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
              placeholder={kind === 'titles' ? t('titles.searchTitles', { n: rows.length }) : t('titles.searchCreatures', { n: rows.length })}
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
              label={t('filter.show')}
              value={filter}
              onChange={(f) => {
                setFilter(f)
                setLimit(PAGE)
              }}
              options={[
                { value: 'all', label: t('filter.all') },
                { value: 'have', label: t('filter.have', { n: have }) },
                { value: 'missing', label: t('filter.missing', { n: rows.length - have }) },
              ]}
            />
            {countLabel}
          </div>
        )}
        {rated ? (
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
            <label className="filter-select">
              <span>{t('planner.sort')}</span>
              <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="rarest">{t('filter.rarest')}</option>
                <option value="common">{t('filter.common')}</option>
                <option value="name">{t('filter.az')}</option>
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
          {tr('titles.profileNote', { n: <b>{character.profile.titles}</b> })}{' '}
          {owned.size ? t('titles.markSoFar', { n: owned.size }) : t('titles.mark')}
        </p>
      )}
      {character && !editable && (
        <p className="muted small">
          {kind === 'titles'
            ? t('titles.readonlyTitles')
            : kind === 'animus'
              ? t('titles.readonlyAnimus')
              : t('titles.readonlyEcho')}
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
                  (tag, ti) =>
                    tag && (
                      <span key={tag} className={ti === 1 ? 'tag tag-ok' : 'tag'}>
                        {tag}
                      </span>
                    ),
                )}
              </div>
              <div className="plan-meta">
                {r.text}
                {rated && ` · ${r.pct == null ? t('card.noneSeen') : t('card.pctOfChars', { pct: formatPct(r.pct) })}`}
              </div>
            </div>
            {r.gain != null && (
              <span className={r.on ? 'gain gain-have' : 'gain'} title={t('titles.charmPoints')}>
                {r.on ? '' : '+'}
                {r.gain}
              </span>
            )}
          </li>
        ))}
        {!visible.length && <li className="plan-row muted">{t('filter.nothingMatches')}</li>}
      </ul>
      {visible.length > limit && (
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'center' }} onClick={() => setLimit((l) => l + PAGE * 2)}>
          {t('planner.showMore', { n: visible.length - limit })}
        </button>
      )}
    </div>
  )
}
