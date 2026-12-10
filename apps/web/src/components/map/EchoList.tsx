/**
 * The map's Echo Wardens tool: each Cyclopedia subarea with the Echo Warden charm points the
 * character can still get there, how many monsters that is, and how big the subarea is (one echo
 * portal per subarea: a small one is quicker to search). A sortable list (see `lib/echoAreas.ts`)
 * sized for the map's side panel (`SubareaList`); picking a row shows the subarea on the map and its monsters.
 * Ticking a Warden as defeated is done on the character's bestiary.
 */
import { useMemo } from 'react'
import { subareaById, type AreasFile } from '../../data/areas'
import type { Catalog } from '../../data/catalog'
import type { Character } from '../../data/characters'
import { echoAreas, echoDensity, type EchoArea } from '../../lib/echoAreas'
import { ToolBar } from './ToolBar'
import { useListView, type ListSort } from '../useListView'
import { MonsterGroups } from './MonsterGroups'
import { SubareaList, type SubareaRow } from './SubareaList'
import { fmt, useT } from '../../i18n'

type Sort = 'density' | 'points' | 'small' | 'name'

const byName = (a: EchoArea, b: EchoArea) => a.sub.name.localeCompare(b.sub.name)
/** How sure the size is: CipSoft's own shape, then the map's points, then TibiaWiki's; unknown last. */
const rank = (a: EchoArea) => (a.basis === 'mask' ? 0 : a.basis === 'official' ? 1 : 2)

/** The orders. Size-based ones keep subareas of unknown size last, whichever way they run, and the
 * surer sizes first. */
function sortsOf(t: (k: 'echo.sortDensity' | 'echo.sortPoints' | 'echo.sortSmall' | 'filter.az') => string): Record<Sort, ListSort<EchoArea>> {
  const unknownLast = { when: (a: EchoArea) => a.tiles == null, compare: byName }
  return {
    density: {
      label: t('echo.sortDensity'),
      dir: 'desc',
      compare: (a, b) => rank(b) - rank(a) || (echoDensity(a) ?? 0) - (echoDensity(b) ?? 0) || a.missingPoints - b.missingPoints,
      last: unknownLast,
    },
    points: {
      label: t('echo.sortPoints'),
      dir: 'desc',
      compare: (a, b) => a.missingPoints - b.missingPoints || a.missing - b.missing,
    },
    small: {
      label: t('echo.sortSmall'),
      dir: 'asc',
      compare: (a, b) => rank(a) - rank(b) || (a.tiles ?? 0) - (b.tiles ?? 0),
      last: unknownLast,
    },
    name: { label: t('filter.az'), dir: 'asc', compare: byName },
  }
}

export function EchoList({
  catalog,
  areas,
  character,
  selected,
  onPick,
  active,
  onPickMonster,
}: {
  catalog: Catalog
  areas: AreasFile
  character: Character
  /** The subarea selected on the map. */
  selected: number
  /** A row was clicked: select the subarea (or clear it, when selected). */
  onPick: (id: number) => void
  /** The monster highlighted on the map (''), and picking one. */
  active: string
  onPickMonster: (key: string) => void
}) {
  const t = useT()
  const all = useMemo(() => echoAreas(catalog, areas, character), [catalog, areas, character])
  const list = useListView<EchoArea, Sort>(all, {
    scope: 'char.echoAreas',
    sorts: sortsOf(t),
    defaultSort: 'density',
    tieBreak: byName,
    filters: {
      ready: { kind: 'check', label: t('echo.readyChip'), hint: t('echo.readyOnly'), match: (a) => a.readyPoints > 0 },
      done: { kind: 'check', label: t('echo.doneChip'), hint: t('echo.showDone'), includes: true, match: (a) => a.missing > 0 },
    },
  })
  const rows = list.items
  const missingTotal = useMemo(() => new Set(all.flatMap((a) => a.monsters.filter((x) => !x.have).map((x) => x.entry.key))).size, [all])

  const rowOf = (a: EchoArea): SubareaRow => ({
    id: a.sub.id,
    name: a.sub.name,
    area: a.area,
    meta: (
      <>
        {t('echo.ofMonsters', { n: a.missing, total: a.monsters.length })}
        {' · '}
        {a.tiles == null ? (
          <span title={t('echo.undergroundHint')}>{t('echo.underground')}</span>
        ) : (
          <>
            {t('echo.tilesN', { n: fmt(a.tiles) })}
            {a.basis !== 'mask' && (
              <span title={t(a.basis === 'wiki' ? 'echo.roughHint' : 'echo.estimatedHint')}>
                {' '}
                {t(a.basis === 'wiki' ? 'echo.rough' : 'echo.estimated')}
              </span>
            )}
          </>
        )}
      </>
    ),
    value: a.missingPoints ? <b className="gain-inline">+{fmt(a.missingPoints)}</b> : <span className="muted">0</span>,
    note: a.readyPoints > 0 && a.readyPoints < a.missingPoints ? t('echo.readyPts', { n: fmt(a.readyPoints) }) : undefined,
    looks: a.monsters.filter((x) => !x.have).map((x) => x.entry.key),
  })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `rowOf` is new each render and reads only `t`
  const shownRows = useMemo(() => rows.map(rowOf), [rows, t])
  const byId = useMemo(() => new Map(all.map((a) => [a.sub.id, a])), [all])
  const pinnedArea = selected ? byId.get(selected) : undefined

  return (
    <>
      <ToolBar
        title={t('echo.title')}
        count={t('echo.countShort', { n: rows.length })}
        info={
          <>
            <p>{t('echo.intro')}</p>
            <p>{t('echo.count', { n: rows.length, monsters: missingTotal })}</p>
            <p>{t('echo.source')}</p>
          </>
        }
        list={list}
      />
      <SubareaList
        rows={shownRows}
        selected={selected}
        pinned={pinnedArea ? rowOf(pinnedArea) : null}
        selectedName={subareaById(areas, selected)?.name}
        onPick={onPick}
        renderOpen={(id) => {
          const a = byId.get(id)
          if (!a) return null
          const spawns = new Map(a.sub.monsters)
          const of = new Map(a.monsters.map((x) => [x.entry.key, x]))
          return (
            <MonsterGroups
              list={a.monsters.map((x) => [x.entry.key, spawns.get(x.entry.key) ?? 0])}
              active={active}
              onPick={onPickMonster}
              chId={character.id}
              aside={(k) => {
                const x = of.get(k)!
                // The icons say defeated and bestiary done; the right side is the bonus.
                return { text: x.have ? <span className="muted">0</span> : <b className="gain-inline">+{x.points}</b>, done: x.have }
              }}
            />
          )
        }}
        empty={t('echo.none')}
      />
    </>
  )
}
