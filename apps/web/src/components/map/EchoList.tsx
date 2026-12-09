/**
 * The map's Echo Wardens tool: each Cyclopedia subarea with the Echo Warden charm points the
 * character can still get there, how many creatures that is, and how big the subarea is (one echo
 * portal per subarea: a small one is quicker to search). A sortable list (see `lib/echoAreas.ts`)
 * sized for the map's side panel (`SubareaList`); picking a row shows the subarea on the map and its creatures.
 * Ticking a Warden as defeated is done on the character's bestiary.
 */
import { useMemo, useState } from 'react'
import { subareaById, type AreasFile } from '../../data/areas'
import type { Catalog } from '../../data/catalog'
import type { Character } from '../../data/characters'
import { useFlippableSort } from '../../data/prefs'
import { echoAreas, echoDensity, type EchoArea } from '../../lib/echoAreas'
import { ToolBar } from './ToolBar'
import { CreatureGroups } from './CreatureGroups'
import { SubareaList, type SubareaRow } from './SubareaList'
import { fmt, useT } from '../../i18n'

type Sort = 'density' | 'points' | 'small' | 'name'
/** Each order's natural direction, for the ASC / DESC button. */
const NATURAL: Record<Sort, 'asc' | 'desc'> = { density: 'desc', points: 'desc', small: 'asc', name: 'asc' }

/** In the size-based orders, the surer the size the earlier: CipSoft's own shape, then the map's
 * points, then TibiaWiki's, then unknown. */
function order(sort: Sort): (a: EchoArea, b: EchoArea) => number {
  const name = (a: EchoArea, b: EchoArea) => a.sub.name.localeCompare(b.sub.name)
  const rank = (a: EchoArea) => (a.tiles == null ? 3 : a.basis === 'mask' ? 0 : a.basis === 'official' ? 1 : 2)
  const sized = (f: (a: EchoArea, b: EchoArea) => number) => (a: EchoArea, b: EchoArea) =>
    rank(a) - rank(b) || f(a, b) || name(a, b)
  switch (sort) {
    case 'density':
      return sized((a, b) => (echoDensity(b) ?? 0) - (echoDensity(a) ?? 0) || b.missingPoints - a.missingPoints)
    case 'small':
      return sized((a, b) => (a.tiles ?? 0) - (b.tiles ?? 0))
    case 'points':
      return (a, b) => b.missingPoints - a.missingPoints || b.missing - a.missing || name(a, b)
    case 'name':
      return name
  }
}

export function EchoList({
  catalog,
  areas,
  character,
  selected,
  onPick,
  active,
  onPickCreature,
}: {
  catalog: Catalog
  areas: AreasFile
  character: Character
  /** The subarea selected on the map. */
  selected: number
  /** A row was clicked: select the subarea (or clear it, when selected). */
  onPick: (id: number) => void
  /** The creature highlighted on the map (''), and picking one. */
  active: string
  onPickCreature: (key: string) => void
}) {
  const t = useT()
  const sortState = useFlippableSort<Sort>('char.echoAreas', NATURAL, 'density')
  const { value: sort, flipped } = sortState
  const [showDone, setShowDone] = useState(false)
  const [readyOnly, setReadyOnly] = useState(false)

  const all = useMemo(() => echoAreas(catalog, areas, character), [catalog, areas, character])
  const rows = useMemo(() => {
    const list = all.filter((a) => (showDone || a.missing > 0) && (!readyOnly || a.readyPoints > 0)).sort(order(sort))
    return flipped ? list.reverse() : list
  }, [all, sort, flipped, showDone, readyOnly])
  const missingTotal = useMemo(() => new Set(all.flatMap((a) => a.creatures.filter((x) => !x.have).map((x) => x.entry.key))).size, [all])
  const sorts = [
    { value: 'density' as const, label: t('echo.sortDensity') },
    { value: 'points' as const, label: t('echo.sortPoints') },
    { value: 'small' as const, label: t('echo.sortSmall') },
    { value: 'name' as const, label: t('filter.az') },
  ]

  const rowOf = (a: EchoArea): SubareaRow => ({
    id: a.sub.id,
    name: a.sub.name,
    area: a.area,
    meta: (
      <>
        {t('echo.ofCreatures', { n: a.missing, total: a.creatures.length })}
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
    looks: a.creatures.filter((x) => !x.have).map((x) => x.entry.key),
  })
  // eslint-disable-next-line react-hooks/exhaustive-deps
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
            <p>{t('map.echoLegend', { name: character.name })}</p>
            <p>{t('echo.count', { n: rows.length, creatures: missingTotal })}</p>
            <p>{t('echo.source')}</p>
          </>
        }
        sort={{ ...sortState, options: sorts }}
        toggles={[
          { label: t('echo.readyChip'), on: readyOnly, onChange: setReadyOnly, hint: t('echo.readyOnly') },
          { label: t('echo.doneChip'), on: showDone, onChange: setShowDone, hint: t('echo.showDone') },
        ]}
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
          const spawns = new Map(a.sub.creatures)
          const of = new Map(a.creatures.map((x) => [x.entry.key, x]))
          return (
            <CreatureGroups
              list={a.creatures.map((x) => [x.entry.key, spawns.get(x.entry.key) ?? 0])}
              active={active}
              onPick={onPickCreature}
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
