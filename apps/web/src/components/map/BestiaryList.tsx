/**
 * The map's Bestiary tool: every subarea with monsters, with the charm points it can still give the
 * character (its unfinished monsters, very rare ones aside; see `lib/mapProgress.ts`), filtered by
 * a monster or subarea name. Picking a monster highlights where it spawns and keeps the subareas
 * it lives in; picking a subarea selects it on the map and opens its monsters.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { anchorOf, areaNameOf, inBox, subareaById, type AreasFile, type MapSubarea, type TileBox } from '../../data/areas'
import { monsterName, monsterOf, type Catalog } from '../../data/catalog'
import { subareaHunts } from '../../lib/mapProgress'
import { formatHours } from '../../lib/planner'
import { MonsterArt } from '../LookSprite'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { MonsterGroups, useProgress } from './MonsterGroups'
import { SubareaList, type SubareaRow } from './SubareaList'
import { ToolBar, type ToolToggle } from './ToolBar'
import { useListView, type ListSort } from '../useListView'
import { fmt, useT } from '../../i18n'

type Sort = 'points' | 'perHour' | 'quick' | 'monsters' | 'name'
const byName = (a: MapSubarea, b: MapSubarea) => a.name.localeCompare(b.name)

type Option = ComboOption & ({ kind: 'monster'; key: string } | { kind: 'subarea'; sub: number })

export function BestiaryList({
  catalog,
  areas,
  chId,
  selected,
  active,
  viewport,
  onPickSubarea,
  onSelectSubarea,
  onPickMonster,
  onClearMonster,
  monsterNote,
  display,
  clickHint,
}: {
  catalog: Catalog
  areas: AreasFile
  /** The character whose points to show ('' for none). */
  chId: string
  /** The subarea selected on the map, and the monster highlighted (''). */
  selected: number
  active: string
  /** The tiles in view, for the "in view" filter. */
  viewport: TileBox | null
  /** A row was clicked (selects it, or clears it when selected). */
  onPickSubarea: (id: number) => void
  /** A subarea was picked in the filter. */
  onSelectSubarea: (id: number) => void
  onPickMonster: (key: string) => void
  onClearMonster: () => void
  /** About the highlighted monster (the floors it spawns on), under the filter. */
  monsterNote?: ReactNode
  /** The map's own display switch (monster looks), after the list's. */
  display: ToolToggle
  /** Whether clicking the map selects a subarea (surface floors). */
  clickHint: boolean
}) {
  const t = useT()
  const progress = useProgress(chId)
  // What was typed, for the monster picked then: the box shows the picked monster's name until
  // something is typed, and a new pick (here or elsewhere) shows its own.
  const [typed, setTyped] = useState<{ for: string; text: string } | null>(null)
  const query = typed?.for === active ? typed.text : active ? monsterName(catalog, active) : ''
  const filterText = typed?.for === active ? typed.text.trim().toLowerCase() : ''
  const nameOf = (k: string) => monsterName(catalog, k)

  const hunts = useMemo(() => (progress ? subareaHunts(areas, progress) : null), [areas, progress])
  const withMonsters = useMemo(() => areas.subareas.filter((s) => s.monsters.length > 0), [areas])

  const rowOf = (s: MapSubarea): SubareaRow => {
    const gain = (k: string) => progress?.plan.get(k)?.gain ?? 0
    const looks = s.monsters.map(([k]) => k)
    if (progress) looks.sort((a, b) => gain(b) - gain(a))
    const hunt = hunts?.get(s.id)
    const monsters = t('map.monstersN', { n: s.monsters.length })
    return {
      id: s.id,
      name: s.name,
      area: areaNameOf(areas, s.area),
      meta: hunt ? `${monsters} · ${t('map.huntTime', { time: formatHours(hunt.hours) })}` : monsters,
      value: hunts ? hunt ? <b className="gain-inline">+{fmt(hunt.gain)}</b> : <span className="muted">0</span> : undefined,
      looks: progress ? looks.filter((k) => gain(k) > 0) : looks,
    }
  }

  const options = useMemo((): Option[] => {
    const seen = new Set<string>()
    const list: Option[] = []
    for (const s of withMonsters)
      for (const [k] of s.monsters) {
        if (seen.has(k)) continue
        seen.add(k)
        const boss = monsterOf(catalog, k)?.metric === 'bosstiary'
        list.push({ id: `c:${k}`, label: nameOf(k), kind: 'monster', key: k, tag: boss ? t('map.tagBoss') : undefined })
      }
    const names = new Set<string>()
    for (const s of withMonsters)
      if (!names.has(s.name) && names.add(s.name))
        list.push({ id: `s:${s.id}`, label: s.name, kind: 'subarea', sub: s.id, hint: areaNameOf(areas, s.area), tag: t('map.subarea') })
    return list.sort((a, b) => a.label.localeCompare(b.label))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `nameOf` is new each render and reads only `catalog`
  }, [withMonsters, catalog, areas, t])

  // The search box and the picked monster narrow the list first; then the sort and the switches.
  const found = useMemo(() => {
    const q = filterText
    return withMonsters
      .filter((s) => !active || s.monsters.some(([k]) => k === active))
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          areaNameOf(areas, s.area).toLowerCase().includes(q) ||
          s.monsters.some(([k]) => nameOf(k).toLowerCase().includes(q)),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `nameOf` is new each render and reads only `catalog`
  }, [withMonsters, filterText, active, areas, catalog])
  // With a character: points left, and the trip's time (subareas with nothing left go last).
  const nothingLeft = { when: (s: MapSubarea) => !hunts?.has(s.id), compare: byName }
  const hunt = (s: MapSubarea) => hunts?.get(s.id) ?? { gain: 0, hours: 1 }
  const sorts: Partial<Record<Sort, ListSort<MapSubarea>>> = {
    ...(hunts && {
      points: { label: t('map.sortPoints'), dir: 'desc' as const, compare: (a: MapSubarea, b: MapSubarea) => hunt(a).gain - hunt(b).gain },
      perHour: {
        label: t('map.sortPerHour'),
        dir: 'desc' as const,
        compare: (a: MapSubarea, b: MapSubarea) => hunt(a).gain / hunt(a).hours - hunt(b).gain / hunt(b).hours,
        last: nothingLeft,
      },
      quick: {
        label: t('map.sortQuick'),
        dir: 'asc' as const,
        compare: (a: MapSubarea, b: MapSubarea) => hunt(a).hours - hunt(b).hours,
        last: nothingLeft,
      },
    }),
    monsters: { label: t('map.sortMonsters'), dir: 'desc', compare: (a, b) => a.monsters.length - b.monsters.length },
    name: { label: t('filter.az'), dir: 'asc', compare: byName },
  }
  const list = useListView(found, {
    scope: 'map.bestiary',
    sorts: sorts as Record<Sort, ListSort<MapSubarea>>,
    defaultSort: hunts ? 'points' : 'monsters',
    tieBreak: byName,
    filters: {
      inView: {
        kind: 'check',
        label: t('map.inView'),
        hint: t('map.inViewHint'),
        match: (s) => {
          const at = viewport && anchorOf(areas, s.id)
          return !viewport || (!!at && inBox(viewport, at[0], at[1]))
        },
      },
      ...(hunts && {
        done: {
          kind: 'check' as const,
          label: t('echo.doneChip'),
          hint: t('map.showDoneHint'),
          includes: true,
          match: (s: MapSubarea) => hunts.has(s.id),
        },
      }),
    },
  })
  const rows = list.items.map(rowOf)

  const selectedSub = selected ? subareaById(areas, selected) : undefined
  const pinned = selectedSub && selectedSub.monsters.length ? rowOf(selectedSub) : null

  return (
    <>
      <ToolBar
        title={t('map.tabBestiary')}
        count={t('echo.countShort', { n: rows.length })}
        info={
          <>
            <p>{t('map.bestiaryInfo')}</p>
            {progress && <p>{t('map.huntInfo')}</p>}
            <p>{t('map.zoomHint')}</p>
            {clickHint && <p>{t('map.clickHint')}</p>}
          </>
        }
        list={list}
        display={display}
      />
      <div className="tool-filter">
        <SearchCombo<Option>
          value={query}
          onInput={(text) => {
            if (active && !text.trim()) return onClearMonster()
            setTyped({ for: active, text })
          }}
          onPick={(o) => {
            setTyped(null)
            if (o.kind === 'subarea') onSelectSubarea(o.sub)
            else onPickMonster(o.key)
          }}
          onClear={() => {
            setTyped(null)
            if (active) onClearMonster()
          }}
          options={options}
          icon={(o) => {
            const c = o.kind === 'monster' ? monsterOf(catalog, o.key) : null
            return c ? <MonsterArt metric={c.metric} entry={c.entry} still /> : null
          }}
          placeholder={t('map.bestiarySearch')}
          label={t('map.bestiarySearch')}
          clearLabel={t('map.clear')}
        />
        {monsterNote}
      </div>
      <SubareaList
        rows={rows}
        selected={selected}
        pinned={pinned}
        selectedName={selectedSub?.name}
        onPick={onPickSubarea}
        renderOpen={(id) => (
          <MonsterGroups list={subareaById(areas, id)?.monsters ?? []} active={active} onPick={onPickMonster} chId={chId} />
        )}
        empty={t('map.noneHere')}
      />
    </>
  )
}
