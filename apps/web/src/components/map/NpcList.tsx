/**
 * The map's NPCs tool: the subareas with NPCs (the travelling traders first, wherever they are
 * today), filtered by an NPC or subarea name. Picking an NPC shows it on the map; picking a
 * subarea selects it and opens its NPCs.
 */
import { useMemo, useState } from 'react'
import { anchorOf, areaNameOf, inBox, subareaById, type AreasFile, type TileBox } from '../../data/areas'
import type { MapNpcSpot } from '../../data/mapNpcs'
import { useFlippableSort } from '../../data/prefs'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { NpcLook, npcHint, travelerNote } from './npcText'
import { LookStrip, SubareaList, type SubareaRow } from './SubareaList'
import { ToolBar, type ToolToggle } from './ToolBar'
import { useT } from '../../i18n'

type Sort = 'npcs' | 'name'
const NATURAL: Record<Sort, 'asc' | 'desc'> = { npcs: 'desc', name: 'asc' }
const LOOKS = 6

type Option = ComboOption & ({ kind: 'npc'; npc: number; look?: number[] } | { kind: 'subarea'; sub: number })

export function NpcList({
  npcs,
  areas,
  selected,
  picked,
  viewport,
  onPickSubarea,
  onSelectSubarea,
  onPickNpc,
  onClearNpc,
  display,
}: {
  npcs: MapNpcSpot[]
  areas: AreasFile
  /** The subarea selected on the map (0: none), and the NPC picked (its index in `npcs`). */
  selected: number
  picked: number | null
  viewport: TileBox | null
  /** A row was clicked (selects it, or clears it when selected). */
  onPickSubarea: (id: number) => void
  /** A subarea was picked in the filter. */
  onSelectSubarea: (id: number) => void
  onPickNpc: (i: number) => void
  onClearNpc: () => void
  /** The map's own display switch (NPCs on the map), after the list's. */
  display: ToolToggle
}) {
  const t = useT()
  // What was typed, for the NPC picked then: the box shows the picked NPC's name until something
  // is typed, and a new pick (here or elsewhere, or none) shows its own.
  const pickedName = picked != null ? (npcs[picked]?.name ?? '') : ''
  const [typed, setTyped] = useState<{ for: number | null; text: string } | null>(null)
  const own = typed?.for === picked ? typed : null
  const query = own ? own.text : pickedName
  const [inView, setInView] = useState(false)
  const sortState = useFlippableSort<Sort>('map.npcs', NATURAL, 'name')
  const sort = sortState.value
  /** NPC indexes by subarea; the travellers (no subarea) apart. */
  const { bySub, travelers } = useMemo(() => {
    const bySub = new Map<number, number[]>()
    const travelers: number[] = []
    npcs.forEach((n, i) => {
      if (n.traveler) return travelers.push(i)
      if (!n.sub) return
      const list = bySub.get(n.sub) ?? []
      list.push(i)
      bySub.set(n.sub, list)
    })
    for (const list of bySub.values()) list.sort((a, b) => npcs[a]!.name.localeCompare(npcs[b]!.name))
    return { bySub, travelers }
  }, [npcs])

  const lookOf = (i: number) => ({ key: i, name: npcs[i]!.name, art: <NpcLook look={npcs[i]!.look!} name={npcs[i]!.name} /> })
  const rowOf = (id: number): SubareaRow => {
    const list = bySub.get(id) ?? []
    const s = subareaById(areas, id)
    const looks = list.filter((i) => npcs[i]!.look).slice(0, LOOKS)
    return {
      id,
      name: s?.name ?? '',
      area: s ? areaNameOf(areas, s.area) : '',
      meta: t('map.npcsN', { n: list.length }),
      preview: looks.length ? <LookStrip looks={looks.map(lookOf)} total={list.length} /> : undefined,
    }
  }

  const options = useMemo((): Option[] => {
    const list: Option[] = npcs.map((n, i) => ({
      id: `n:${i}`,
      label: n.name,
      kind: 'npc' as const,
      npc: i,
      look: n.look,
      tag: t('map.tagNpc'),
      hint: npcHint(t, n) ?? subareaById(areas, n.sub)?.name ?? t('map.floorShort', { z: n.z }),
    }))
    for (const id of bySub.keys()) {
      const s = subareaById(areas, id)!
      list.push({ id: `s:${id}`, label: s.name, kind: 'subarea', sub: id, hint: areaNameOf(areas, s.area), tag: t('map.subarea') })
    }
    return list.sort((a, b) => a.label.localeCompare(b.label))
  }, [npcs, bySub, areas, t])

  // Typed text filters by any name; the picked NPC's own name (untouched) only where it stands.
  const q = query.trim().toLowerCase()
  const exact = !own && !!pickedName
  const rows = useMemo(() => {
    const box = inView ? viewport : null
    const nameOf = (id: number) => subareaById(areas, id)!.name
    const name = (a: number, b: number) => nameOf(a).localeCompare(nameOf(b))
    const ids = [...bySub.keys()]
      .filter((id) => {
        if (!q) return true
        const here = bySub.get(id)!
        if (exact) return here.some((i) => npcs[i]!.name.toLowerCase() === q)
        const s = subareaById(areas, id)!
        return (
          s.name.toLowerCase().includes(q) ||
          areaNameOf(areas, s.area).toLowerCase().includes(q) ||
          here.some((i) => npcs[i]!.name.toLowerCase().includes(q))
        )
      })
      .filter((id) => {
        const at = box && (anchorOf(areas, id) ?? [npcs[bySub.get(id)![0]!]!.x, npcs[bySub.get(id)![0]!]!.y])
        return !box || (!!at && inBox(box, at[0], at[1]))
      })
      .sort(sort === 'npcs' ? (a, b) => bySub.get(b)!.length - bySub.get(a)!.length || name(a, b) : name)
    if (sortState.flipped) ids.reverse()
    return ids.map(rowOf)
    // The viewport only matters with "in view" on: panning doesn't redo the list otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bySub, q, exact, inView && viewport, sort, sortState.flipped, areas])

  const pinned = selected && bySub.has(selected) ? rowOf(selected) : null
  const pickedNpc = picked != null ? npcs[picked] : undefined

  const npcButton = (i: number, where?: string) => {
    const n = npcs[i]!
    return (
      <li key={i}>
        <button type="button" className="map-creature" aria-pressed={i === picked} onClick={() => (i === picked ? onClearNpc() : onPickNpc(i))}>
          <span className="plan-sprite small-sprite">{n.look ? <NpcLook look={n.look} name={n.name} /> : <span className="map-npc static" />}</span>
          <span className="map-creature-name">{n.name}</span>
          <span className="muted small">{where ?? t('map.floorShort', { z: n.z })}</span>
        </button>
      </li>
    )
  }

  // The travelling traders, as a row of their own (when the box is empty or names one of them).
  const shownTraders = travelers.filter((i) => !q || npcs[i]!.name.toLowerCase().includes(q))
  const tradersOpen = picked != null && !!npcs[picked]?.traveler
  const traders = shownTraders.length
    ? {
        row: {
          id: -1,
          name: t('map.tradersTitle'),
          area: '',
          meta: [...new Set(shownTraders.map((i) => npcs[i]!.name))]
            .map((name) => {
              const towns = shownTraders.filter((i) => npcs[i]!.name === name).map((i) => npcs[i]!.town)
              return `${name} · ${towns.length > 1 ? t('map.townsN', { n: towns.length }) : towns[0]}`
            })
            .join(' — '),
          preview: <LookStrip looks={[...new Map(shownTraders.map((i) => [npcs[i]!.name, i])).values()].filter((i) => npcs[i]!.look).map(lookOf)} />,
        },
        // Like a subarea: open while a trader is picked (and no subarea selected), picking the
        // first one when clicked.
        open: tradersOpen,
        onPick: () => (tradersOpen ? onClearNpc() : onPickNpc(shownTraders[0]!)),
        body: <ul className="map-creatures">{shownTraders.map((i) => npcButton(i, npcs[i]!.town))}</ul>,
      }
    : null

  return (
    <>
      <ToolBar
        title={t('map.tabNpcs')}
        count={t('echo.countShort', { n: rows.length })}
        info={<p>{t('map.npcInfo')}</p>}
        sort={{
          ...sortState,
          options: [
            { value: 'name' as const, label: t('filter.az') },
            { value: 'npcs' as const, label: t('map.sortNpcs') },
          ],
        }}
        toggles={[{ label: t('map.inView'), on: inView, onChange: setInView, hint: t('map.inViewHint') }, display]}
      />
      <div className="tool-filter">
        <SearchCombo<Option>
          value={query}
          onInput={(text) => {
            if (picked != null && !text.trim()) return onClearNpc()
            setTyped({ for: picked, text })
          }}
          onPick={(o) => {
            setTyped(null)
            if (o.kind === 'subarea') onSelectSubarea(o.sub)
            else onPickNpc(o.npc)
          }}
          onClear={() => {
            setTyped(null)
            if (picked != null) onClearNpc()
          }}
          options={options}
          icon={(o) => (o.kind === 'npc' ? o.look ? <NpcLook look={o.look} name={o.label} /> : <span className="map-npc static" /> : null)}
          placeholder={t('map.npcSearch')}
          label={t('map.npcSearch')}
          clearLabel={t('map.clear')}
        />
        {pickedNpc?.traveler && <p className="muted small tool-note">{travelerNote(t, pickedNpc)}</p>}
      </div>
      <SubareaList
        rows={rows}
        selected={selected}
        pinned={pinned}
        selectedName={subareaById(areas, selected)?.name}
        onPick={onPickSubarea}
        renderOpen={(id) => <ul className="map-creatures">{(bySub.get(id) ?? []).map((i) => npcButton(i))}</ul>}
        empty={t('map.npcsNone')}
        top={traders ?? undefined}
      />
    </>
  )
}
