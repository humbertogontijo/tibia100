/**
 * The map's NPCs tool: the subareas with NPCs (the travelling traders first, wherever they are
 * today), filtered by an NPC or subarea name. Picking an NPC shows it on the map (its button beside
 * opens its details); picking a subarea selects it and opens its NPCs.
 */
import { useMemo, useState } from 'react'
import { anchorOf, areaNameOf, inBox, subareaById, type AreasFile, type TileBox } from '../../data/areas'
import type { MapNpcSpot } from '../../data/mapNpcs'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { NpcLook, npcHint, travelerNote } from './npcText'
import { NpcInfoButton } from '../NpcDetails'
import { LookStrip, SubareaList, type SubareaRow } from './SubareaList'
import { ToolBar, type ToolToggle } from './ToolBar'
import { useListView } from '../useListView'
import { useT } from '../../i18n'

type Sort = 'npcs' | 'name'
/** Looks shown on a row before "+n": one line of 64px looks in the side panel. */
const LOOKS = 3

type Option = ComboOption & ({ kind: 'npc'; npc: number; look?: number[] } | { kind: 'subarea'; sub: number })

export function NpcList({
  npcs,
  areas,
  selected,
  picked,
  tradersOpen,
  onToggleTraders,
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
  /** Whether the Travelling traders group is open (mutually exclusive with `selected`). */
  tradersOpen: boolean
  onToggleTraders: () => void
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
  /** NPC indexes by subarea (a traveller is in his town's subarea too); the travellers apart. */
  const { bySub, travelers } = useMemo(() => {
    const bySub = new Map<number, number[]>()
    const travelers: number[] = []
    npcs.forEach((n, i) => {
      if (n.traveler) travelers.push(i)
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
  const found = useMemo(
    () =>
      [...bySub.keys()].filter((id) => {
        if (!q) return true
        const here = bySub.get(id)!
        if (exact) return here.some((i) => npcs[i]!.name.toLowerCase() === q)
        const s = subareaById(areas, id)!
        return (
          s.name.toLowerCase().includes(q) ||
          areaNameOf(areas, s.area).toLowerCase().includes(q) ||
          here.some((i) => npcs[i]!.name.toLowerCase().includes(q))
        )
      }),
    [bySub, q, exact, areas, npcs],
  )
  const nameOf = (id: number) => subareaById(areas, id)!.name
  const byName = (a: number, b: number) => nameOf(a).localeCompare(nameOf(b))
  const list = useListView<number, Sort>(found, {
    scope: 'map.npcs',
    sorts: {
      name: { label: t('filter.az'), dir: 'asc', compare: byName },
      npcs: { label: t('map.sortNpcs'), dir: 'desc', compare: (a, b) => bySub.get(a)!.length - bySub.get(b)!.length },
    },
    defaultSort: 'name',
    tieBreak: byName,
    filters: {
      inView: {
        kind: 'check',
        label: t('map.inView'),
        hint: t('map.inViewHint'),
        match: (id) => {
          const first = npcs[bySub.get(id)![0]!]!
          const at = viewport && (anchorOf(areas, id) ?? [first.x, first.y])
          return !viewport || (!!at && inBox(viewport, at[0], at[1]))
        },
      },
    },
  })
  const rows = list.items.map(rowOf)

  const pinned = selected && bySub.has(selected) ? rowOf(selected) : null
  const pickedNpc = picked != null ? npcs[picked] : undefined

  const npcButton = (i: number, where?: string) => {
    const n = npcs[i]!
    return (
      <li key={i} className="map-row">
        <button type="button" className="map-monster" aria-pressed={i === picked} onClick={() => (i === picked ? onClearNpc() : onPickNpc(i))}>
          <span className="plan-sprite small-sprite">{n.look ? <NpcLook look={n.look} name={n.name} /> : <span className="map-npc static" />}</span>
          <span className="map-monster-name">{n.name}</span>
          <span className="muted small">{where ?? t('map.floorShort', { z: n.z })}</span>
        </button>
        <NpcInfoButton name={n.name} />
      </li>
    )
  }

  // The travelling traders, as an expandable row of their own (filtered only by what was typed, so
  // picking one trader keeps the others listed right beside him).
  const typedQ = own ? own.text.trim().toLowerCase() : ''
  const shownTraders = travelers.filter((i) => !typedQ || npcs[i]!.name.toLowerCase().includes(typedQ))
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
        // Virtual group: toggling opens or closes its list without preselecting a trader. Opening
        // it clears any selected subarea so only one group is open at a time.
        open: tradersOpen,
        onPick: onToggleTraders,
        body: <ul className="map-monsters">{shownTraders.map((i) => npcButton(i, npcs[i]!.town))}</ul>,
      }
    : null

  return (
    <>
      <ToolBar
        title={t('map.tabNpcs')}
        count={t('echo.countShort', { n: rows.length })}
        info={<p>{t('map.npcInfo')}</p>}
        list={list}
        display={display}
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
        renderOpen={(id) => <ul className="map-monsters">{(bySub.get(id) ?? []).map((i) => npcButton(i))}</ul>}
        empty={t('map.npcsNone')}
        top={traders ?? undefined}
      />
    </>
  )
}
