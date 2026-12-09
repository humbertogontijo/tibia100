/**
 * The map's Bestiary tool: every subarea with creatures, with the charm points it can still give the
 * character (its unfinished creatures, very rare ones aside; see `lib/mapProgress.ts`), filtered by
 * a creature or subarea name. Picking a creature highlights where it spawns and keeps the subareas
 * it lives in; picking a subarea selects it on the map and opens its creatures.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { anchorOf, areaNameOf, inBox, subareaById, type AreasFile, type MapSubarea, type TileBox } from '../../data/areas'
import { creatureName, creatureOf, type Catalog } from '../../data/catalog'
import { useFlippableSort } from '../../data/prefs'
import { subareaPoints } from '../../lib/mapProgress'
import { CreatureArt } from '../LookSprite'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { CreatureGroups, useProgress } from './CreatureGroups'
import { SubareaList, type SubareaRow } from './SubareaList'
import { ToolBar, type ToolToggle } from './ToolBar'
import { fmt, useT } from '../../i18n'

type Sort = 'points' | 'creatures' | 'name'
const NATURAL: Record<Sort, 'asc' | 'desc'> = { points: 'desc', creatures: 'desc', name: 'asc' }

type Option = ComboOption & ({ kind: 'creature'; key: string } | { kind: 'subarea'; sub: number })

export function BestiaryList({
  catalog,
  areas,
  chId,
  selected,
  active,
  viewport,
  onPickSubarea,
  onSelectSubarea,
  onPickCreature,
  onClearCreature,
  creatureNote,
  display,
  clickHint,
}: {
  catalog: Catalog
  areas: AreasFile
  /** The character whose points to show ('' for none). */
  chId: string
  /** The subarea selected on the map, and the creature highlighted (''). */
  selected: number
  active: string
  /** The tiles in view, for the "in view" filter. */
  viewport: TileBox | null
  /** A row was clicked (selects it, or clears it when selected). */
  onPickSubarea: (id: number) => void
  /** A subarea was picked in the filter. */
  onSelectSubarea: (id: number) => void
  onPickCreature: (key: string) => void
  onClearCreature: () => void
  /** About the highlighted creature (the floors it spawns on), under the filter. */
  creatureNote?: ReactNode
  /** The map's own display switch (creature looks), after the list's. */
  display: ToolToggle
  /** Whether clicking the map selects a subarea (surface floors). */
  clickHint: boolean
}) {
  const t = useT()
  const progress = useProgress(chId)
  // What was typed, for the creature picked then: the box shows the picked creature's name until
  // something is typed, and a new pick (here or elsewhere) shows its own.
  const [typed, setTyped] = useState<{ for: string; text: string } | null>(null)
  const query = typed?.for === active ? typed.text : active ? creatureName(catalog, active) : ''
  const filterText = typed?.for === active ? typed.text.trim().toLowerCase() : ''
  const [inView, setInView] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const sortState = useFlippableSort<Sort>('map.bestiary', NATURAL, 'points')
  const sort: Sort = sortState.value === 'points' && !progress ? 'creatures' : sortState.value
  const nameOf = (k: string) => creatureName(catalog, k)

  const points = useMemo(() => (progress ? subareaPoints(areas, progress) : null), [areas, progress])
  const withCreatures = useMemo(() => areas.subareas.filter((s) => s.creatures.length > 0), [areas])

  const rowOf = (s: MapSubarea): SubareaRow => {
    const gain = (k: string) => progress?.plan.get(k)?.gain ?? 0
    const looks = s.creatures.map(([k]) => k)
    if (progress) looks.sort((a, b) => gain(b) - gain(a))
    const p = points?.get(s.id) ?? 0
    return {
      id: s.id,
      name: s.name,
      area: areaNameOf(areas, s.area),
      meta: t('map.creaturesN', { n: s.creatures.length }),
      value: points ? p ? <b className="gain-inline">+{fmt(p)}</b> : <span className="muted">0</span> : undefined,
      looks: progress ? looks.filter((k) => gain(k) > 0) : looks,
    }
  }

  const options = useMemo((): Option[] => {
    const seen = new Set<string>()
    const list: Option[] = []
    for (const s of withCreatures)
      for (const [k] of s.creatures) {
        if (seen.has(k)) continue
        seen.add(k)
        const boss = creatureOf(catalog, k)?.metric === 'bosstiary'
        list.push({ id: `c:${k}`, label: nameOf(k), kind: 'creature', key: k, tag: boss ? t('map.tagBoss') : undefined })
      }
    const names = new Set<string>()
    for (const s of withCreatures)
      if (!names.has(s.name) && names.add(s.name))
        list.push({ id: `s:${s.id}`, label: s.name, kind: 'subarea', sub: s.id, hint: areaNameOf(areas, s.area), tag: t('map.subarea') })
    return list.sort((a, b) => a.label.localeCompare(b.label))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withCreatures, catalog, areas, t])

  const rows = useMemo(() => {
    const q = filterText
    const box = inView ? viewport : null
    const list = withCreatures
      .filter((s) => !active || s.creatures.some(([k]) => k === active))
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          areaNameOf(areas, s.area).toLowerCase().includes(q) ||
          s.creatures.some(([k]) => nameOf(k).toLowerCase().includes(q)),
      )
      .filter((s) => {
        const at = box && anchorOf(areas, s.id)
        return !box || (!!at && inBox(box, at[0], at[1]))
      })
      .filter((s) => !points || showDone || (points.get(s.id) ?? 0) > 0)
    const name = (a: MapSubarea, b: MapSubarea) => a.name.localeCompare(b.name)
    list.sort(
      sort === 'points'
        ? (a, b) => (points?.get(b.id) ?? 0) - (points?.get(a.id) ?? 0) || name(a, b)
        : sort === 'creatures'
          ? (a, b) => b.creatures.length - a.creatures.length || name(a, b)
          : name,
    )
    if (sortState.flipped) list.reverse()
    return list.map(rowOf)
    // The viewport only matters with "in view" on: panning doesn't redo the list otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withCreatures, filterText, active, inView && viewport, showDone, points, sort, sortState.flipped, areas, catalog])

  const selectedSub = selected ? subareaById(areas, selected) : undefined
  const pinned = selectedSub && selectedSub.creatures.length ? rowOf(selectedSub) : null
  const sorts = [
    ...(progress ? [{ value: 'points' as const, label: t('map.sortPoints') }] : []),
    { value: 'creatures' as const, label: t('map.sortCreatures') },
    { value: 'name' as const, label: t('filter.az') },
  ]

  return (
    <>
      <ToolBar
        title={t('map.tabBestiary')}
        count={t('echo.countShort', { n: rows.length })}
        info={
          <>
            <p>{t('map.bestiaryInfo')}</p>
            {progress && <p>{t('map.shadeLegend', { name: progress.character.name })}</p>}
            <p>{t('map.zoomHint')}</p>
            {clickHint && <p>{t('map.clickHint')}</p>}
          </>
        }
        sort={{ ...sortState, value: sort, options: sorts }}
        toggles={[
          { label: t('map.inView'), on: inView, onChange: setInView, hint: t('map.inViewHint') },
          ...(progress ? [{ label: t('echo.doneChip'), on: showDone, onChange: setShowDone, hint: t('map.showDoneHint') }] : []),
          display,
        ]}
      />
      <div className="tool-filter">
        <SearchCombo<Option>
          value={query}
          onInput={(text) => {
            if (active && !text.trim()) return onClearCreature()
            setTyped({ for: active, text })
          }}
          onPick={(o) => {
            setTyped(null)
            if (o.kind === 'subarea') onSelectSubarea(o.sub)
            else onPickCreature(o.key)
          }}
          onClear={() => {
            setTyped(null)
            if (active) onClearCreature()
          }}
          options={options}
          icon={(o) => {
            const c = o.kind === 'creature' ? creatureOf(catalog, o.key) : null
            return c ? <CreatureArt metric={c.metric} entry={c.entry} still /> : null
          }}
          placeholder={t('map.bestiarySearch')}
          label={t('map.bestiarySearch')}
          clearLabel={t('map.clear')}
        />
        {creatureNote}
      </div>
      <SubareaList
        rows={rows}
        selected={selected}
        pinned={pinned}
        selectedName={selectedSub?.name}
        onPick={onPickSubarea}
        renderOpen={(id) => (
          <CreatureGroups list={subareaById(areas, id)?.creatures ?? []} active={active} onPick={onPickCreature} chId={chId} />
        )}
        empty={t('map.noneHere')}
      />
    </>
  )
}
