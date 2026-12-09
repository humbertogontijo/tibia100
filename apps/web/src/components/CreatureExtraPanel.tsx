import { useMemo } from 'react'
import { creatureEchoPoints } from '@tibia100/shared/completion'
import { animusPct, echoPct, type BestiaryEntry, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { hasEcho } from '../lib/progress'
import { gameOrder } from '../lib/gameOrder'
import { useOpenEntry } from './EntryDetails'
import { ListBar } from './ListControls'
import { ListRow } from './ListRow'
import { EntryArt } from './Slot'
import { RarityCell } from './ui'
import { rarityFilter, useListView, type ListSort } from './useListView'
import { labels, useT } from '../i18n'

type Row = {
  key: string
  entry: BestiaryEntry
  name: string
  on: boolean
  meta: string
  pct: number | null
  count: number | null
}

const byName = (a: Row, b: Row) => a.name.localeCompare(b.name)
const PAGE = 120

const SORT_LABEL = labels({
  game: 'filter.game',
  rarest: 'filter.rarest',
  common: 'filter.common',
  name: 'filter.az',
})

/**
 * Explore view for Echo Wardens and Animus Masteries, ranked by their own Char Bazaar rarity
 * (`echoPct` / `animusPct`) rather than bestiary completion rarity.
 */
export function CreatureExtraPanel({
  catalog,
  kind,
  character,
}: {
  catalog: Catalog
  kind: 'echo' | 'animus'
  character?: Character
}) {
  const t = useT()
  const openEntry = useOpenEntry()
  const owned = useMemo(() => new Set(character?.[kind] ?? []), [character, kind])

  const rows: Row[] = useMemo(() => {
    const entries = kind === 'echo' ? catalog.bestiary.filter(hasEcho) : catalog.bestiary
    return entries.map((e) => {
      const pct = kind === 'echo' ? echoPct(catalog, e) : animusPct(catalog, e)
      const count = kind === 'echo' ? (e.echo ?? null) : (e.animus ?? null)
      const parts = [e.class, kind === 'echo' ? `${creatureEchoPoints(e)} echo` : e.difficulty].filter(Boolean)
      return {
        key: e.key,
        entry: e,
        name: e.name,
        on: owned.has(e.key),
        meta: parts.join(' · '),
        pct,
        count,
      }
    })
  }, [catalog, kind, owned])

  const rarer = (a: Row, b: Row) => (a.pct ?? 0) - (b.pct ?? 0)
  const bestiaryOrder = useMemo(() => gameOrder('bestiary', character?.sex ?? 'male'), [character?.sex])
  const sorts: Record<string, ListSort<Row>> = {
    rarest: { label: t('sort.rarity'), compare: rarer, dir: 'asc' },
    game: {
      label: SORT_LABEL.game,
      compare: (a, b) => bestiaryOrder({ entry: a.entry, owned: a.on }, { entry: b.entry, owned: b.on }),
      dir: 'asc',
    },
    name: { label: SORT_LABEL.name, compare: byName, dir: 'asc' },
    common: { label: SORT_LABEL.common, compare: rarer, dir: 'desc' },
  }

  const list = useListView(rows, {
    scope: `explore.${kind}`,
    sorts,
    defaultSort: 'rarest',
    primary: 3,
    tieBreak: byName,
    search: (r) => [r.name, r.entry.class ?? ''],
    page: PAGE,
    filters: {
      ...(character && {
        show: {
          kind: 'show',
          label: t('filter.show'),
          initial: 'all',
          options: [
            { value: 'all', label: t('filter.all') },
            { value: 'have', label: (n: number) => t('filter.have', { n }) },
            { value: 'missing', label: (n: number) => t('filter.missing', { n }) },
          ],
          match: (r: Row, v: string) => v === 'all' || (v === 'have') === r.on,
        },
      }),
      rarity: rarityFilter(t('filter.rarity'), (r: Row) => r.pct),
    },
  })

  const ranked = !character && (list.sort.value === 'rarest' || list.sort.value === 'common')

  return (
    <div className="stack gap-12">
      <ListBar
        list={list}
        search={{ label: t('cat.search', { n: rows.length, what: '' }), placeholder: t('cat.search', { n: rows.length, what: '' }) }}
        count={(n) => `${n}`}
      />
      <ul className="plan-list card">
        {list.shown.map((r, i) => (
          <ListRow
            key={r.key}
            rank={ranked ? i + 1 : undefined}
            art={<EntryArt metric="bestiary" entry={r.entry} />}
            pct={r.pct}
            rated
            owned={character ? r.on : undefined}
            name={r.name}
            meta={r.meta || undefined}
            right={<RarityCell pct={r.pct} count={r.count} />}
            onOpen={() => openEntry?.({ metric: 'bestiary', key: r.key })}
          />
        ))}
        {!list.items.length && <li className="plan-row muted">{t('filter.nothingMatches')}</li>}
      </ul>
      {list.more > 0 && (
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'center' }} onClick={list.showMore}>
          {t('planner.showMore', { n: list.more })}
        </button>
      )}
    </div>
  )
}
