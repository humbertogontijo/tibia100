import { useMemo, useState } from 'react'
import { normalizeLookup, titlePct, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { ownedTitles, titleName } from '../lib/titles'
import { tierOf, type Tier } from '../lib/rarity'
import { IconCrown } from './icons'
import { CheckButton, RarityCell, Segmented } from './ui'
import { ListRow } from './ListRow'
import { labels, tr, useT } from '../i18n'
import { FilterSelect, ListFilters, RarityFilter, SortControl } from './ListControls'
import { titleOrder } from '../lib/gameOrder'
import { useSortPref } from '../data/prefs'

type Filter = 'all' | 'have' | 'missing'
/** `value` and `points` are the buttons every category has: titles give no points, so value is how
 * common a title is and the prize how rare. */
type Sort = 'value' | 'points' | 'game' | 'rarest' | 'common' | 'name'
/** Titles: permanent ones, or the ones that can be lost (the game's title filters). */
type Kept = '' | 'permanent' | 'temporary'

const SORT_LABEL: Record<Sort, string> = labels({
  value: 'sort.value',
  points: 'sort.prize',
  game: 'filter.game',
  rarest: 'filter.rarest',
  common: 'filter.common',
  name: 'filter.az',
})

const PAGE = 120

/**
 * Titles: a list the player ticks by hand (titles their data already proves are flagged). Rarity
 * comes from Char Bazaar characters. Without a character (Explore) it's a rarity ranking. (Echo
 * Wardens and Animus Masteries show on the bestiary's rows.)
 */
export function TitlesPanel({
  catalog,
  character,
  editable = false,
  onToggle,
}: {
  catalog: Catalog
  character?: Character
  editable?: boolean
  onToggle?: (key: string, on: boolean) => void
}) {
  // A character's page opens on what's left.
  const [filter, setFilter] = useState<Filter>(character ? 'missing' : 'all')
  // The same buttons as every category (see CategoryPanel's `primarySorts`); the rest sit under More.
  const sorts: Sort[] = character ? ['common', 'value', 'points', 'game', 'name'] : ['rarest', 'game', 'name', 'common']
  const [flipped, setFlipped] = useState(false)
  const [sort, setSort] = useSortPref<Sort>(`${character ? 'char' : 'all'}.titles`, sorts, character ? 'common' : 'rarest')
  const [kept, setKept] = useState<Kept>('')
  const [tier, setTier] = useState<Tier | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const owned = useMemo(() => (character ? ownedTitles(catalog, character) : new Set<string>()), [catalog, character])
  const q = normalizeLookup(query)
  const sex = { sex: character?.sex ?? 'male' }
  const t = useT()

  const rows = catalog.title.map((e) => ({
    key: e.key,
    name: titleName(e, sex),
    on: owned.has(e.key),
    text: e.description ?? e.notes ?? '',
    tags: [e.permanent ? null : t('plan.canBeLost')] as (string | null)[],
    pct: titlePct(catalog, e),
    permanent: e.permanent as boolean | null,
  }))
  const visible = rows
    .filter(
      (r) =>
        (filter === 'all' || (filter === 'have') === r.on) &&
        (!tier || tierOf(r.pct) === tier) &&
        (!kept || r.permanent === (kept === 'permanent')) &&
        (!q || normalizeLookup(r.name).includes(q) || normalizeLookup(r.text).includes(q)),
    )
    .sort((a, b) => {
      if (sort === 'game') return titleOrder(a, b)
      if (sort !== 'name') {
        const d = (a.pct ?? 0) - (b.pct ?? 0)
        if (d) return sort === 'rarest' || sort === 'points' ? d : -d
      }
      return a.name.localeCompare(b.name)
    })
  if (flipped) visible.reverse()
  const desc = sort === 'value' || sort === 'points' || (sort === 'common' && !character)
  const dir = desc !== flipped ? 'desc' : 'asc'
  const have = rows.filter((r) => r.on).length
  const ranked = !character && (sort === 'rarest' || sort === 'common')
  const keptCount = (p: boolean) => rows.filter((r) => r.permanent === p).length

  const countLabel = t('planner.titlesN', { n: visible.length })
  const filtered = Boolean(query.trim()) || filter !== 'all' || tier != null || kept !== ''

  return (
    <div className="stack gap-12">
      <ListFilters
        search={{
          value: query,
          onChange: (v) => {
            setQuery(v)
            setLimit(PAGE)
          },
          label: t('titles.searchTitles', { n: rows.length }),
          placeholder: t('titles.searchTitles', { n: rows.length }),
        }}
        sort={
          <SortControl
            value={sort}
            onChange={(v) => {
              setSort(v)
              setFlipped(false)
            }}
            primary={character ? 4 : 3}
            dir={dir}
            onFlip={() => setFlipped((f) => !f)}
            options={sorts.map((s) => ({
              value: s,
              label: character && s === 'common' ? t('sort.difficulty') : !character && s === 'rarest' ? t('sort.rarity') : SORT_LABEL[s],
            }))}
          />
        }
        show={
          character && (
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
              <FilterSelect
                  label={t('facet.type')}
                  value={kept}
                  anyLabel={t('filter.all')}
                  onChange={(v) => {
                    setKept(v)
                    setLimit(PAGE)
                  }}
                  options={[
                    { value: 'permanent', label: t('filter.permanent'), count: keptCount(true) },
                    { value: 'temporary', label: t('filter.temporary'), count: keptCount(false) },
                  ]}
                />
          </>
        }
        count={countLabel}
        onClear={
          filtered
            ? () => {
                setQuery('')
                setFilter('all')
                setTier(null)
                setKept('')
                setLimit(PAGE)
              }
            : undefined
        }
      />
      {character?.profile?.titles != null && (
        <p className="small">
          {tr('titles.profileNote', { n: <b>{character.profile.titles}</b> })}{' '}
          {owned.size ? t('titles.markSoFar', { n: owned.size }) : t('titles.mark')}
        </p>
      )}
      {character && !editable && (
        <p className="muted small">
          {t('titles.readonlyTitles')}
        </p>
      )}
      <ul className="plan-list card">
        {visible.slice(0, limit).map((r, i) => (
          <ListRow
            key={r.key}
            rank={ranked ? i + 1 : undefined}
            lead={character && editable ? <CheckButton on={r.on} label={r.name} onToggle={() => onToggle?.(r.key, !r.on)} /> : undefined}
            art={<IconCrown />}
            pct={r.pct}
            rated
            owned={character ? (r.on ? (editable ? undefined : true) : false) : undefined}
            name={r.name}
            tags={r.tags.map(
              (tag, ti) =>
                tag && (
                  <span key={tag} className={ti === 1 ? 'tag tag-ok' : 'tag'}>
                    {tag}
                  </span>
                ),
            )}
            meta={r.text || undefined}
            right={<RarityCell pct={r.pct} />}
            onOpen={null}
          />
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
