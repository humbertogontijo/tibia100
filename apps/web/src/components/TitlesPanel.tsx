import { useMemo } from 'react'
import { titlePct, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { ownedTitles, titleName } from '../lib/titles'
import { EntryArt } from './Slot'
import { RarityCell } from './ui'
import { EntryCheck } from './EntryControls'
import type { EntryEdit } from '../lib/entryEdit'
import { ListRow } from './ListRow'
import { useOpenEntry } from './OpenEntry'
import { labels, tr, useT } from '../i18n'
import { ListBar } from './ListControls'
import { rarityFilter, useListView, type ListSort } from './useListView'
import { titleOrder } from '../lib/gameOrder'

/** `value` and `points` are the buttons every category has: titles give no points, so value is how
 * common a title is and the prize how rare. */
type Sort = 'value' | 'points' | 'game' | 'rarest' | 'common' | 'name'
type Row = {
  key: string
  name: string
  on: boolean
  text: string
  tags: (string | null)[]
  pct: number | null
  /** Permanent, or can be lost (the game's title filters). */
  permanent: boolean | null
}
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name)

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
  onEdit,
}: {
  catalog: Catalog
  character?: Character
  editable?: boolean
  /** While editing: one change to the character's hold on a title (see `applyEdit`). */
  onEdit?: (key: string, e: EntryEdit) => void
}) {
  const t = useT()
  const openEntry = useOpenEntry()
  const owned = useMemo(() => (character ? ownedTitles(catalog, character) : new Set<string>()), [catalog, character])
  const sex = { sex: character?.sex ?? 'male' }

  const rows: Row[] = catalog.title.map((e) => ({
    key: e.key,
    name: titleName(e, sex),
    on: owned.has(e.key),
    text: e.description ?? e.notes ?? '',
    tags: [e.permanent ? null : t('plan.canBeLost')] as (string | null)[],
    pct: titlePct(catalog, e),
    permanent: e.permanent as boolean | null,
  }))

  // Lower `pct` is rarer. The same buttons as every category (see CategoryPanel's `primarySorts`);
  // the rest sit under More.
  const rarer = (a: Row, b: Row) => (a.pct ?? 0) - (b.pct ?? 0)
  const commoner = (a: Row, b: Row) => -rarer(a, b)
  const game = { label: SORT_LABEL.game, compare: titleOrder, dir: 'asc' as const }
  const name = { label: SORT_LABEL.name, compare: byName, dir: 'asc' as const }
  const sorts: Record<string, ListSort<Row>> = character
    ? {
        common: { label: t('sort.difficulty'), compare: commoner, dir: 'asc' },
        value: { label: SORT_LABEL.value, compare: rarer, dir: 'desc' },
        points: { label: SORT_LABEL.points, compare: commoner, dir: 'desc' },
        game,
        name,
      }
    : {
        rarest: { label: t('sort.rarity'), compare: rarer, dir: 'asc' },
        game,
        name,
        common: { label: SORT_LABEL.common, compare: rarer, dir: 'desc' },
      }

  const list = useListView(rows, {
    scope: `${character ? 'char' : 'all'}.titles`,
    sorts,
    defaultSort: character ? 'common' : 'rarest',
    primary: character ? 4 : 3,
    tieBreak: byName,
    search: (r) => [r.name, r.text],
    page: PAGE,
    filters: {
      // A character's page opens on what's left.
      ...(character && {
        show: {
          kind: 'show',
          label: t('filter.show'),
          initial: 'missing',
          options: [
            { value: 'all', label: t('filter.all') },
            { value: 'have', label: (n: number) => t('filter.have', { n }) },
            { value: 'missing', label: (n: number) => t('filter.missing', { n }) },
          ],
          match: (r: Row, v: string) => v === 'all' || (v === 'have') === r.on,
        },
      }),
      rarity: rarityFilter(t('filter.rarity'), (r: Row) => r.pct),
      kept: {
        kind: 'choice',
        label: t('facet.type'),
        anyLabel: t('filter.all'),
        options: [
          { value: 'permanent', label: t('filter.permanent') },
          { value: 'temporary', label: t('filter.temporary') },
        ],
        match: (r, v) => r.permanent === (v === 'permanent'),
      },
    },
  })
  const ranked = !character && (list.sort.value === 'rarest' || list.sort.value === 'common')

  return (
    <div className="stack gap-12">
      <ListBar
        list={list}
        search={{ label: t('titles.searchTitles', { n: rows.length }), placeholder: t('titles.searchTitles', { n: rows.length }) }}
        count={(n) => t('planner.titlesN', { n })}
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
        {list.shown.map((r, i) => (
          <ListRow
            key={r.key}
            rank={ranked ? i + 1 : undefined}
            lead={character && editable && onEdit ? <EntryCheck name={r.name} progress={{ owned: r.on }} onEdit={(e) => onEdit(r.key, e)} /> : undefined}
            art={<EntryArt metric="title" entry={r} />}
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
            onOpen={openEntry && (() => openEntry({ metric: 'title', key: r.key }))}
          />
        ))}
        {!list.items.length && <li className="plan-row muted">{t('filter.nothingMatches')}</li>}
      </ul>
      {list.more > 0 && (
        <button type="button" className="btn btn-sm self-center" onClick={list.showMore}>
          {t('planner.showMore', { n: list.more })}
        </button>
      )}
    </div>
  )
}
