/**
 * The map's Bosstiary tool: every bosstiary boss, filtered by name, class and the map view. Picking a
 * boss shows only its pins and centres the map on one (the map shows where; the row doesn't repeat
 * it); picking it again shows every boss again. Pins: `spawns.json`'s `bosses` (see the site data's
 * `bossPins`).
 */
import { EntryInfoButton } from '../EntryDetails'
import { useMemo, type ReactNode } from 'react'
import type { BosstiaryEntry, Catalog } from '../../data/catalog'
import { inBox, type TileBox } from '../../data/areas'
import type { BossPin, SpawnsFile } from '../../data/spawns'
import { MonsterArt } from '../LookSprite'
import { MonsterStatus, useProgress } from './MonsterGroups'
import { ToolBar, type ToolToggle } from './ToolBar'
import { useListView, type ListSort } from '../useListView'
import { IconSearch } from '../icons'
import { useT } from '../../i18n'

type Sort = 'name' | 'class'
const CLASSES = ['Bane', 'Archfoe', 'Nemesis']
const byName = (a: BosstiaryEntry, b: BosstiaryEntry) => a.name.localeCompare(b.name)

export function BossList({
  catalog,
  spawns,
  chId,
  active,
  z,
  viewport,
  onPick,
  display,
}: {
  catalog: Catalog
  spawns: SpawnsFile
  /** The character whose progress to show ('' for none). */
  chId: string
  /** The boss picked ('' for none). */
  active: string
  /** The floor on the map. */
  z: number
  viewport: TileBox | null
  /** A row was clicked: show that boss alone (or, when it is the one shown, all again). */
  onPick: (key: string) => void
  display: ToolToggle
}) {
  const t = useT()
  const progress = useProgress(chId)
  const pinsOf = (k: string) => spawns.bosses[k] ?? []
  const all = useMemo(() => [...catalog.index.bosstiary.values()], [catalog])
  const done = (b: BosstiaryEntry) => progress?.of(b.key).status === 'done'
  const classRank = (b: BosstiaryEntry) => (b.class ? CLASSES.indexOf(b.class) : CLASSES.length)
  const sorts: Record<Sort, ListSort<BosstiaryEntry>> = {
    name: { label: t('filter.az'), dir: 'asc', compare: byName },
    class: { label: t('map.bossClass'), dir: 'asc', compare: (a, b) => classRank(a) - classRank(b) },
  }
  const list = useListView(all, {
    scope: 'map.bosses',
    sorts,
    defaultSort: 'name',
    tieBreak: byName,
    search: (b) => b.name,
    page: 60,
    filters: {
      class: {
        kind: 'choice',
        label: t('map.bossClass'),
        options: CLASSES.map((c) => ({ value: c, label: c })),
        match: (b, v) => b.class === v,
      },
      placed: { kind: 'check', label: t('map.bossPlaced'), hint: t('map.bossPlacedHint'), match: (b) => pinsOf(b.key).length > 0 },
      inView: {
        kind: 'check',
        label: t('map.inView'),
        hint: t('map.bossInView'),
        match: (b) => !viewport || pinsOf(b.key).some((p) => p[2] === z && inBox(viewport, p[0], p[1])),
      },
      ...(progress && {
        done: { kind: 'check' as const, label: t('echo.doneChip'), hint: t('map.bossDoneHint'), includes: true, match: (b: BosstiaryEntry) => !done(b) },
      }),
    },
  })

  const picked = active ? catalog.index.bosstiary.get(active) : undefined
  return (
    <>
      <ToolBar
        title={t('map.tabBosses')}
        count={t('map.bossesN', { n: list.items.length })}
        info={<p>{t('map.bossInfo')}</p>}
        list={list}
        display={display}
      />
      <div className="tool-filter">
        <label className="search">
          <IconSearch />
          <span className="sr-only">{t('map.bossSearch')}</span>
          <input className="input" type="search" placeholder={t('map.bossSearch')} value={list.query} onChange={(e) => list.setQuery(e.target.value)} />
        </label>
        {picked && !pinsOf(picked.key).length && <p className="muted small spawn-places">{t('map.bossNoPins')}</p>}
      </div>
      <ul className="map-monsters map-bosses">
        {(picked && !list.items.includes(picked) ? [picked, ...list.shown] : list.shown).map((b) => (
          <BossRow key={b.key} entry={b} pins={pinsOf(b.key)} on={b.key === active} done={done(b)} onPick={onPick}>
            {progress && <MonsterStatus progress={progress} metric="bosstiary" entry={b} />}
          </BossRow>
        ))}
      </ul>
      {list.more > 0 && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={list.showMore}>
          {t('map.showMore', { n: list.more })}
        </button>
      )}
      {!list.items.length && <p className="muted small">{t('map.noneHere')}</p>}
    </>
  )
}

function BossRow({
  entry,
  pins,
  on,
  done,
  onPick,
  children,
}: {
  entry: BosstiaryEntry
  pins: BossPin[]
  on: boolean
  done: boolean
  onPick: (key: string) => void
  children?: ReactNode
}) {
  const t = useT()
  return (
    <li className="map-row">
      <button
        type="button"
        className={`map-monster${done ? ' done' : ''}`}
        aria-pressed={on}
        onClick={() => onPick(entry.key)}
        title={pins.length ? undefined : t('map.bossNoPins')}
      >
        <span className="plan-sprite small-sprite">
          <MonsterArt metric="bosstiary" entry={entry} still />
        </span>
        <span className="map-monster-name">{entry.name}</span>
        {children}
      </button>
      <EntryInfoButton target={{ metric: 'bosstiary', key: entry.key }} name={entry.name} />
    </li>
  )
}
