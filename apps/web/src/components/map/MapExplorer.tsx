/**
 * The world map, laid out like the game's Cyclopedia map: a side panel beside the map, with
 * character, floor and subarea on top and one tool at a time below (the bestiary by subarea
 * (./BestiaryList), NPCs (./NpcList), Echo Wardens (./EchoList), exiva results (./ExivaPanel)).
 * The map draws only what the open tool is about: creatures for the bestiary, Echo Wardens and
 * exiva, NPCs for the NPCs tab. The Tools page's map and the map dialog (`MapDialog`)
 * both show it, keeping its state (`MapState`) in the URL or in the dialog.
 *
 * Floor images come from TibiaMaps (github.com/tibiamaps/tibia-map-data, MIT, made for hotlinking);
 * spawns from `spawns.json`; areas, subareas and NPCs from `areas.json`.
 *
 * Subareas only exist on floors 0-7 (their shapes are the surface's): there the map outlines them,
 * a click selects one (it blinks yellow, like the game client's) and the panel opens it. Creatures
 * show as a marker per group of spawns (`lib/spawnGroups.ts`); the selected subarea's markers open
 * a card with their creatures, and on the NPCs tab its NPCs can be picked. Underground, where there
 * are no shapes to click, every marker and NPC can be. With a
 * character, the bestiary tab shades subareas by the charm points they still hold for it and dims
 * the creatures it has finished (see `lib/mapProgress.ts`).
 */
import { echoAreas } from '../../lib/echoAreas'
import { EchoList } from './EchoList'
import { BestiaryList } from './BestiaryList'
import { GROUND, floorLabel } from './floors'
import { SpawnPlaces } from './SpawnPlaces'
import { NpcList } from './NpcList'
import { NpcLook, travelerNote } from './npcText'
import { CreatureStatus, useProgress } from './CreatureGroups'
import { ExivaPanel, NO_EXIVA, type ExivaState } from './ExivaPanel'
import { fitsAll, type Cast } from '../../lib/exiva'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CreatureArt } from '../LookSprite'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { useCatalogState } from '../../data/CatalogProvider'
import { useCharacters, type Character } from '../../data/characters'
import { anchorOf, areaNameOf, findPlace, forEachBorderTile, forEachRun, gridOf, isPlace, labelOf, subareaAt, subareaById, useAreas } from '../../data/areas'
import { useMapNpcs } from '../../data/mapNpcs'
import { busiestSquare, floorsOf, useSpawns, type SpawnSquare } from '../../data/spawns'
import { subareaPoints } from '../../lib/mapProgress'
import { floorGroups, groupLevel, type SpawnGroup } from '../../lib/spawnGroups'
import { useT } from '../../i18n'
import { CharacterSelect } from '../CharacterSelect'

const TILES = 'https://tibiamaps.github.io/tibia-map-data'
/** TibiaMaps' `bounds.json`: the floor images' top-left tile and size (1 px per tile). */
const BOUNDS = { xMin: 31744, yMin: 30976, width: 2560, height: 2048 }
export { GROUND } from './floors'
const MIN_SCALE = 0.2
const MAX_SCALE = 8
const THAIS = { x: 32369, y: 32241 }
/** Below this scale the map names areas; at or above it, subareas. */
const SUBAREA_LABELS_AT = 1
/** NPC and creature looks show from this scale (a 16-tile spawn square is then 32 px). */
const NPCS_AT = 2
const LOOKS_AT = 0.5
/** Above this many spawn groups around the view, creature markers are left out. */
const MAX_SPOTS = 500
/** Markers are rendered for the view plus a margin, snapped to squares this many tiles wide, so
 * panning only moves their layer and re-renders them when the view crosses into a new square. */
const MARK_CHUNK = 64
/** The scale the map zooms to when centering on a search result. */
const FOCUS_SCALE = 2
/** A press that moves less than this (px) is a click. */
const CLICK_SLOP = 5
const floorName = (z: number) => String(z).padStart(2, '0')

/**
 * What the map shows, as the page's URL keeps it: `c` creature key, `z` floor (null: not given, the
 * creature's busiest floor or the ground), `a` subarea id, `n` an NPC's name, `p` a place to find by
 * name (a subarea, else an area: a raid's), `ch` a saved character's id, `tab` the side panel's tool
 * (one at a time, so each gets the panel's full height).
 */
export type MapState = { c: string; z: number | null; a: number; n: string; p: string; ch: string; tab: MapTab }
export type MapTab = 'bestiary' | 'npcs' | 'echo' | 'exiva'
export const NO_MAP_STATE: MapState = { c: '', z: null, a: 0, n: '', p: '', ch: '', tab: 'bestiary' }

type View = { x: number; y: number; s: number }
/** The tiles in view and the scale, reported once the map stops moving. */
type Viewport = { x0: number; y0: number; x1: number; y1: number; s: number }
/** A request to center the map; `n` makes each request new. */
type Focus = { x: number; y: number; s: number; n: number }
const EMPTY: SpawnSquare[] = []


export function MapExplorer({
  state,
  onChange,
  characterPicker = true,
}: {
  state: MapState
  /** Changes to `state`; `z: GROUND` is the ground floor (the page leaves it out of the URL). */
  onChange: (next: Partial<MapState>) => void
  /** Whether the panel picks the character itself (false where the page above already does). */
  characterPicker?: boolean
}) {
  const t = useT()
  const { catalog } = useCatalogState()
  const { spawns, failed } = useSpawns()
  const areas = useAreas()
  const characters = useCharacters()
  const character: Character | null = characters.find((c) => c.id === state.ch) ?? null
  const world = character?.world.trim() ?? ''
  const npcs = useMapNpcs(world)
  const key = state.c
  const z = state.z ?? GROUND
  const onSurface = z <= (areas?.subareaFloor ?? GROUND)
  /** The NPC picked in the search, by its index in `npcs`. */
  const [npc, setNpc] = useState<number | null>(null)
  const [showNpcs, setShowNpcs] = useState(true)
  const [showLooks, setShowLooks] = useState(true)
  // Text typed in the subarea box, for the subarea selected then: it shows the selected one's
  // name until something is typed, and a new selection (from anywhere) shows its own.
  const [typedSub, setTypedSub] = useState<{ for: number; text: string } | null>(null)
  const [exiva, setExiva] = useState<ExivaState>(NO_EXIVA)
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const focusN = useRef(0)
  const centerOn = (x: number, y: number, s: number) => setFocus({ x, y, s, n: ++focusN.current })
  // Each change merges into the latest state, so several in one handler add up (the URL-backed
  // state only catches up on the next render).
  const latest = useRef(state)
  latest.current = state
  const update = (next: Partial<MapState>) => {
    latest.current = { ...latest.current, ...next }
    onChange(latest.current)
  }

  const subareaOptions = useMemo((): (ComboOption & { sub: number })[] => {
    if (!areas) return []
    const seen = new Set<string>()
    return areas.subareas
      .filter((s) => isPlace(s) && !seen.has(s.name) && seen.add(s.name))
      .map((s) => ({ id: String(s.id), sub: s.id, label: s.name, hint: areaNameOf(areas, s.area) }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [areas])
  const squares: SpawnSquare[] = (key && spawns?.spawns[key]) || EMPTY
  const floors = useMemo(() => floorsOf(squares), [squares])
  const cell = spawns?.cell ?? 16

  const found = areas && state.a ? subareaById(areas, state.a) : undefined
  const subarea = found?.origin ? found : null
  const selected = onSurface ? subarea : null
  const subQuery = typedSub?.for === state.a ? typedSub.text : (subarea?.name ?? '')

  /** Centers on where `k` spawns most on floor `fz`. */
  const focusCreature = (k: string, fz: number) => {
    const spot = spawns?.spawns[k] && busiestSquare(spawns.spawns[k]!, fz, cell)
    if (spot) centerOn(spot[0] + cell / 2, spot[1] + cell / 2, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }

  const pickNpc = (i: number) => {
    const found = npcs?.[i]
    if (!found) return
    setNpc(i)
    // A travelling trader stands outside every subarea: picking one leaves the selected subarea.
    update({ c: '', n: found.name, z: found.z, ...(found.traveler ? { a: 0 } : {}) })
    centerOn(found.x, found.y, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }

  // Opening a link: its NPC, else its creature (on the floor where it spawns most), else its place,
  // else its subarea, else Thais.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !spawns || !areas || !npcs) return
    opened.current = true
    if (state.n) {
      const i = npcs.findIndex((n) => n.name.toLowerCase() === state.n.toLowerCase())
      if (i >= 0) {
        update({ tab: 'npcs' })
        return pickNpc(i)
      }
    }
    if (key) {
      const fz = state.z ?? floors[0]?.z ?? z
      if (fz !== z) update({ z: fz })
      focusCreature(key, fz)
      if (spawns.spawns[key]) return
    }
    const place = state.p ? findPlace(areas, state.p) : null
    if (place) {
      update({ p: '', a: place.subarea?.id ?? 0, z: GROUND })
      return centerOn(place.at[0], place.at[1], place.subarea ? 1.5 : 1)
    }
    const label = subarea && labelOf(subarea)
    if (label) centerOn(label[0], label[1], 1.5)
    else centerOn(THAIS.x, THAIS.y, 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spawns, areas, npcs])

  const clearNpc = () => {
    setNpc(null)
    update({ n: '' })
  }
  /** Going to another subarea drops the picked NPC unless it stands there. */
  const leaveNpc = (id: number) => {
    if (id && npc != null && npcs?.[npc]?.sub !== id) clearNpc()
  }

  /** From a list: highlight where it spawns (again: stop), staying on this floor when it spawns here. */
  const pickListed = (k: string) => (k === key ? update({ c: '' }) : highlightCreature(k))
  const highlightCreature = (k: string) => {
    setNpc(null)
    const on = spawns?.spawns[k] ? floorsOf(spawns.spawns[k]!) : []
    if (on.some((f) => f.z === z) || !on[0]) return update({ c: k, n: '' })
    update({ c: k, n: '', z: on[0].z })
    focusCreature(k, on[0].z)
  }

  /** Selects a subarea, going up to the surface when below it, and centers on it. */
  const pickSubarea = (id: number) => {
    update({ a: id, ...(onSurface ? {} : { z: GROUND }) })
    const s = areas && subareaById(areas, id)
    const label = s && labelOf(s)
    if (label) centerOn(label[0], label[1], Math.max(viewport?.s ?? 1, 1.5))
  }

  const typeSubarea = (name: string) => {
    if (!name.trim()) return update({ a: 0 })
    setTypedSub({ for: state.a, text: name })
  }

  // Echo Wardens are a character's.
  const tab: MapTab = state.tab === 'echo' && !character ? 'bestiary' : state.tab
  const tabs: MapTab[] = character ? ['bestiary', 'npcs', 'echo', 'exiva'] : ['bestiary', 'npcs', 'exiva']
  const tabLabel = (k: MapTab) =>
    k === 'bestiary' ? t('map.tabBestiary') : k === 'npcs' ? t('map.tabNpcs') : k === 'echo' ? t('map.tabEcho') : t('exiva.title')

  // What the map draws for the open tab: creatures for all but NPCs, NPCs only on theirs.
  const creatureLayer = tab !== 'npcs'
  // On the Echo Wardens tab the map shades subareas by the Echo Warden points still there.
  const echoShade = useMemo(() => {
    if (tab !== 'echo' || !character || !catalog || !areas) return null
    return new Map(echoAreas(catalog, areas, character).filter((a) => a.missingPoints > 0).map((a) => [a.sub.id, a.missingPoints]))
  }, [tab, character, catalog, areas])

  /** A list's row: select the subarea (again: clear it). */
  const toggleArea = (id: number) => (state.a === id ? update({ a: 0 }) : showArea(id))
  /** Selects a subarea and shows it: its shape, else (none) where its first NPC stands. */
  const showArea = (id: number) => {
    const s = areas && subareaById(areas, id)
    if (s && labelOf(s)) return pickSubarea(id)
    const at = areas && anchorOf(areas, id)
    update({ a: id, ...(at ? { z: at[2] } : {}) })
    if (at) centerOn(at[0], at[1], Math.max(viewport?.s ?? 1, FOCUS_SCALE))
  }
  // Where the highlighted creature spawns (floor, then places), under the Bestiary filter.
  const creatureNote =
    key && spawns && areas ? (
      <SpawnPlaces
        spawns={spawns}
        areas={areas}
        creature={key}
        z={z}
        onFloor={(fz) => {
          update({ z: fz })
          focusCreature(key, fz)
        }}
        onGo={(x, y) => centerOn(x + 0.5, y + 0.5, Math.max(viewport?.s ?? 0, FOCUS_SCALE))}
      />
    ) : null

  return (
    <div className="map-explorer">
      {failed && <p className="muted">{t('map.failed')}</p>}
      <div className="map-page">
        <div className="map-tools">
          <section className="map-section map-fields">
            {characterPicker && characters.length > 0 && (
              <div className="map-field">
                <label htmlFor="map-character">{t('map.character')}</label>
                <CharacterSelect
                  id="map-character"
                  className="input select"
                  characters={characters}
                  value={character?.id ?? ''}
                  onChange={(ch) => update({ ch })}
                />
              </div>
            )}
            <div className="map-field">
              <label htmlFor="map-floor">{t('map.floor')}</label>
              <select id="map-floor" className="input select" value={z} onChange={(e) => update({ z: Number(e.target.value) })}>
                {Array.from({ length: 16 }, (_, i) => (
                  <option key={i} value={i}>
                    {floorLabel(t, i)}
                  </option>
                ))}
              </select>
            </div>
            <div className="map-field map-field-wide">
              <span>{t('map.subarea')}</span>
              <SearchCombo
                value={subQuery}
                onInput={typeSubarea}
                onPick={(o) => {
                  setTypedSub(null)
                  pickSubarea(o.sub)
                }}
                onClear={() => typeSubarea('')}
                options={subareaOptions}
                placeholder={areas ? t('map.subareaSearch') : t('common.loading')}
                label={t('map.subarea')}
                clearLabel={t('map.clear')}
                disabled={!areas}
              />
            </div>
          </section>
          <div className="seg map-tabs" role="group" aria-label={t('map.listLabel')}>
            {tabs.map((k) => (
              <button key={k} type="button" aria-pressed={tab === k} onClick={() => update({ tab: k })}>
                {tabLabel(k)}
                {k === 'exiva' && exiva.casts.length > 0 && <span className="muted"> · {exiva.casts.length}</span>}
              </button>
            ))}
          </div>
        </div>
        <MapView
          z={z}
          surface={onSurface}
          showNpcs={showNpcs}
          showLooks={creatureLayer && showLooks}
          npcLayer={tab === 'npcs'}
          shadeLayer={tab === 'bestiary' || tab === 'echo'}
          active={creatureLayer ? key : ''}
          onPickCreature={pickListed}
          onPickNpc={(i) => (i === npc ? clearNpc() : pickNpc(i))}
          area={state.a}
          selected={selected?.id ?? 0}
          onSelect={(id) => {
            update({ a: id })
            leaveNpc(id)
          }}
          focus={focus}
          onViewport={setViewport}
          onFloor={(fz) => update({ z: fz })}
          npc={npc}
          world={world}
          chId={character?.id ?? ''}
          shade={echoShade}
          exivaCasts={exiva.casts}
          exivaPicking={!!exiva.pending}
          onPickTile={(tile) =>
            setExiva((e) => (e.pending ? { casts: [...e.casts, { exiva: e.pending, from: [tile.x, tile.y, z] }], pending: null } : e))
          }
        />
        {tab === 'exiva' ? (
          <div className="map-list">
            <ExivaPanel state={exiva} onChange={setExiva} spawns={spawns} onPickCreature={pickListed} active={key} />
          </div>
        ) : tab === 'echo' && character ? (
          <section className="map-list map-section">
            {catalog && areas ? (
              <EchoList
                catalog={catalog}
                areas={areas}
                character={character}
                selected={state.a}
                onPick={toggleArea}
                active={key}
                onPickCreature={pickListed}
              />
            ) : (
              <p className="muted small">{t('common.loading')}</p>
            )}
          </section>
        ) : tab === 'npcs' ? (
          <section className="map-list map-section">
            {npcs && areas ? (
              <NpcList
                npcs={npcs}
                areas={areas}
                selected={state.a}
                picked={npc}
                viewport={viewport}
                onPickSubarea={(id) => {
                  toggleArea(id)
                  leaveNpc(id)
                }}
                onSelectSubarea={(id) => {
                  showArea(id)
                  leaveNpc(id)
                }}
                onPickNpc={(i) => pickNpc(i)}
                onClearNpc={clearNpc}
                display={{ label: t('map.npcsChip'), on: showNpcs, onChange: setShowNpcs, hint: t('map.npcs') }}
              />
            ) : (
              <p className="muted small">{t('common.loading')}</p>
            )}
          </section>
        ) : (
          <section className="map-list map-section" aria-live="polite">
            {catalog && areas ? (
              <BestiaryList
                catalog={catalog}
                areas={areas}
                chId={character?.id ?? ''}
                selected={state.a}
                active={key}
                viewport={viewport}
                onPickSubarea={toggleArea}
                onSelectSubarea={showArea}
                onPickCreature={pickListed}
                onClearCreature={() => update({ c: '' })}
                creatureNote={creatureNote}
                clickHint={onSurface}
                display={{ label: t('map.looksChip'), on: showLooks, onChange: setShowLooks, hint: t('map.creatureLooks') }}
              />
            ) : (
              <p className="muted small">{t('common.loading')}</p>
            )}
          </section>
        )}
      </div>
      <p className="muted small map-credit">
        {t('map.credit')}{' '}
        <a href="https://tibiamaps.io/" target="_blank" rel="noreferrer">
          TibiaMaps.io
        </a>
        {' · '}
        {t('map.spawnSource')}
      </p>
    </div>
  )
}

// Components below read the big data (areas, catalog) from their hooks rather than taking it as
// props: React's development build logs changed props by walking them, which froze the page.

function MapView({
  z,
  surface,
  showNpcs,
  showLooks,
  npcLayer,
  shadeLayer,
  active,
  onPickCreature,
  onPickNpc,
  area,
  selected,
  onSelect,
  focus,
  onViewport,
  onFloor,
  npc,
  world,
  chId,
  shade,
  exivaCasts,
  exivaPicking,
  onPickTile,
}: {
  z: number
  /** Outline and name the subareas (floors 0-7). */
  surface: boolean
  showNpcs: boolean
  /** Draw creature looks in the spawn squares. */
  showLooks: boolean
  /** Draw NPCs at all (all of them with `showNpcs`, else the picked one and the travellers). */
  npcLayer: boolean
  /** Tint subareas by points (the character's charm points, or `shade`). */
  shadeLayer: boolean
  /** The searched creature, shown first in its squares. */
  active: string
  onPickCreature: (key: string) => void
  onPickNpc: (i: number) => void
  /** The subarea selected: on the surface only its creatures and NPCs can be clicked (a click
   * elsewhere selects a subarea); underground, with no shapes to click, they all can. */
  area: number
  selected: number
  onSelect: (id: number) => void
  focus: Focus | null
  onViewport: (v: Viewport) => void
  onFloor: (z: number) => void
  /** The NPC picked in the search (index in `areas.npcs`), always shown. */
  npc: number | null
  /** The world whose travelling NPCs to show ('' for any). */
  world: string
  /** The character whose progress to shade ('' for none). */
  chId: string
  /** Points per subarea to shade instead of the character's charm points (the Echo Wardens tab). */
  shade: Map<number, number> | null
  /** Exiva casts to shade where the target can be on this floor (none: no shading). */
  exivaCasts: Cast[]
  /** A pasted exiva waits for where it was cast: the next click picks that tile. */
  exivaPicking: boolean
  onPickTile: (tile: { x: number; y: number }) => void
}) {
  const t = useT()
  const file = useAreas()
  const areas = surface ? file : null
  const grid = file ? gridOf(file) : null
  const box = useRef<HTMLDivElement>(null)
  const borderCanvas = useRef<HTMLCanvasElement>(null)
  const selectCanvas = useRef<HTMLCanvasElement>(null)
  const progressCanvas = useRef<HTMLCanvasElement>(null)
  const progress = useProgress(chId)
  const hoverCanvas = useRef<HTMLCanvasElement>(null)
  const exivaCanvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 0.5 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  /** The spawn group whose card is open (its id), closed on another floor or subarea. */
  const [card, setCard] = useState<string | null>(null)
  // Zooming regroups the markers, so an open card's group may be gone.
  const level = groupLevel(view.s).span
  useEffect(() => setCard(null), [z, area, showLooks, level, active])
  const closeCard = useCallback(() => setCard(null), [])
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const [broken, setBroken] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  /** The press under way, and what it started on: the map captures the pointer, so the release's own
   * target is the map, not the marker clicked. */
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  /** A press has moved far enough to be a drag (for the cursor). */
  const [dragging, setDragging] = useState(false)
  const viewRef = useRef(view)
  viewRef.current = view
  const hoverId = areas && grid && hover ? subareaAt(grid, hover.x, hover.y) : 0
  const subName = (id: number) => areas?.subareas.find((s) => s.id === id)?.name

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!focus) return
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    setView({ s: focus.s, x: r.width / 2 - (focus.x - BOUNDS.xMin) * focus.s, y: r.height / 2 - (focus.y - BOUNDS.yMin) * focus.s })
  }, [focus])

  // Report what is in view once the map settles.
  useEffect(() => {
    if (!size.w) return
    const id = setTimeout(() => {
      const x0 = Math.floor(-view.x / view.s) + BOUNDS.xMin
      const y0 = Math.floor(-view.y / view.s) + BOUNDS.yMin
      onViewport({ x0, y0, x1: x0 + Math.ceil(size.w / view.s), y1: y0 + Math.ceil(size.h / view.s), s: view.s })
    }, 200)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, size])

  useEffect(() => setBroken(false), [z])

  // Exiva: everything the casts rule out is dimmed (in 2×2 blocks), each cast marked where it was cast.
  useEffect(() => {
    const ctx = exivaCanvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    if (!exivaCasts.length) return
    const img = ctx.createImageData(BOUNDS.width, BOUNDS.height)
    const B = 2
    for (let by = 0; by < BOUNDS.height; by += B)
      for (let bx = 0; bx < BOUNDS.width; bx += B) {
        if (fitsAll(exivaCasts, [bx + BOUNDS.xMin, by + BOUNDS.yMin, z])) continue
        for (let y = by; y < Math.min(by + B, BOUNDS.height); y++)
          for (let x = bx; x < Math.min(bx + B, BOUNDS.width); x++) img.data[(y * BOUNDS.width + x) * 4 + 3] = 140
      }
    ctx.putImageData(img, 0, 0)
    ctx.fillStyle = 'rgba(80, 200, 255, 1)'
    for (const c of exivaCasts) {
      const [x, y] = [c.from[0] - BOUNDS.xMin, c.from[1] - BOUNDS.yMin]
      ctx.fillRect(x - 6, y, 13, 1)
      ctx.fillRect(x, y - 6, 1, 13)
    }
  }, [exivaCasts, z])

  // The canvases are big, so each redraw clears only what the last one drew.
  const hoverDrawn = useRef(new Dirty())

  // Every subarea's border, once: the shapes are the same on every floor that has them.
  useEffect(() => {
    const ctx = borderCanvas.current?.getContext('2d')
    if (!ctx || !grid) return
    const img = ctx.createImageData(BOUNDS.width, BOUNDS.height)
    const px = new Uint32Array(img.data.buffer)
    const white = new Uint8ClampedArray([255, 255, 255, 150])
    const color = new Uint32Array(white.buffer)[0]!
    forEachBorderTile(grid, null, (x, y) => {
      const cx = x - BOUNDS.xMin
      const cy = y - BOUNDS.yMin
      if (cx >= 0 && cy >= 0 && cx < BOUNDS.width && cy < BOUNDS.height) px[cy * BOUNDS.width + cx] = color
    })
    ctx.putImageData(img, 0, 0)
  }, [grid])

  // With a character: each subarea tinted by the charm points it still holds for them (or by the
  // `shade` points given).
  useEffect(() => {
    const ctx = progressCanvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    if (!grid || !file || !shadeLayer || !(shade || progress)) return
    const points = shade ?? subareaPoints(file, progress!)
    const most = Math.max(1, ...points.values())
    // Colour per subarea id, by its share of the most (square root, so small ones still show); purple,
    // which no terrain on the map is.
    const colors = new Uint32Array(65536)
    const rgba = new Uint8ClampedArray(4)
    const word = new Uint32Array(rgba.buffer)
    for (const [id, n] of points) {
      rgba.set([170, 80, 255, Math.round(30 + 110 * Math.sqrt(n / most))])
      colors[id] = word[0]!
    }
    const img = ctx.createImageData(BOUNDS.width, BOUNDS.height)
    const px = new Uint32Array(img.data.buffer)
    const { ids, width, height } = grid
    const ox = grid.x - BOUNDS.xMin
    const oy = grid.y - BOUNDS.yMin
    for (let cy = 0; cy < height; cy++) {
      const y = cy + oy
      if (y < 0 || y >= BOUNDS.height) continue
      for (let cx = 0, i = cy * width; cx < width; cx++, i++) {
        const c = colors[ids[i]!]
        const x = cx + ox
        if (c && x >= 0 && x < BOUNDS.width) px[y * BOUNDS.width + x] = c
      }
    }
    ctx.putImageData(img, 0, 0)
  }, [grid, file, progress, shade, shadeLayer])

  // The selection (filled yellow, blinking, with a gold border: the rest of the map stays as it is)
  // and the hovered subarea, on their own canvases so moving the mouse doesn't redraw the selection.
  useEffect(() => {
    const ctx = selectCanvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    const sel = areas && grid && selected ? areas.subareas.find((x) => x.id === selected) : null
    if (!sel || !grid || !areas) return
    ctx.fillStyle = 'rgba(255, 220, 60, 0.45)'
    forEachRun(sel, (x, y, len) => ctx.fillRect(x - BOUNDS.xMin, y - BOUNDS.yMin, len, 1))
    ctx.fillStyle = 'rgba(255, 210, 80, 1)'
    forEachBorderTile(grid, selected, (x, y) => ctx.fillRect(x - BOUNDS.xMin, y - BOUNDS.yMin, 1, 1), areas.subareas)
  }, [areas, grid, selected])

  useEffect(() => {
    const ctx = hoverCanvas.current?.getContext('2d')
    if (!ctx) return
    hoverDrawn.current.clear(ctx)
    const s = areas && hoverId && hoverId !== selected ? areas.subareas.find((x) => x.id === hoverId) : null
    if (!s) return
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)'
    forEachRun(s, (x, y, len) => {
      ctx.fillRect(x - BOUNDS.xMin, y - BOUNDS.yMin, len, 1)
      hoverDrawn.current.add(x - BOUNDS.xMin, y - BOUNDS.yMin, len, 1)
    })
  }, [areas, hoverId, selected])

  const zoomAt = (cx: number, cy: number, factor: number) =>
    setView((v) => {
      const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.s * factor))
      return { s, x: cx - ((cx - v.x) * s) / v.s, y: cy - ((cy - v.y) * s) / v.s }
    })

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const tileAt = (clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect()
    const v = viewRef.current
    return { x: Math.floor((clientX - r.left - v.x) / v.s) + BOUNDS.xMin, y: Math.floor((clientY - r.top - v.y) / v.s) + BOUNDS.yMin }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, .map-card')) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    press.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : null
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const prev = pointers.current.get(e.pointerId)
    const tile = tileAt(e.clientX, e.clientY)
    setHover((h) => (h && h.x === tile.x && h.y === tile.y ? h : tile))
    if (!prev) return
    // A drag (or a pinch) keeps the pointer once it starts; a click is left to what it was on.
    const dragged = !press.current || press.current.moved || Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > CLICK_SLOP
    if (!dragged) return
    if (press.current && !press.current.moved) {
      press.current.moved = true
      setDragging(true)
    }
    const el = e.currentTarget as HTMLElement
    if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId)
    const all = [...pointers.current.entries()]
    if (all.length === 2) {
      const other = all.find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(prev.x - other.x, prev.y - other.y)
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y)
      if (before > 0) zoomAt((e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top, after / before)
    } else {
      setView((v) => ({ ...v, x: v.x + e.clientX - prev.x, y: v.y + e.clientY - prev.y }))
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const wasPress = pointers.current.has(e.pointerId) && press.current && !press.current.moved && pointers.current.size === 1
    pointers.current.delete(e.pointerId)
    const click = wasPress && e.type === 'pointerup'
    const target = e.target as HTMLElement
    const group = click ? target.closest<HTMLElement>('[data-group]') : null
    const npcAt = click ? target.closest<HTMLElement>('[data-npc]') : null
    if (click && exivaPicking) onPickTile(tileAt(e.clientX, e.clientY))
    else if (group) setCard(group.dataset.group === card ? null : group.dataset.group!)
    else if (npcAt) onPickNpc(Number(npcAt.dataset.npc))
    // A click beside an open card only closes it.
    else if (click && card) setCard(null)
    else if (click && areas && grid) {
      const tile = tileAt(e.clientX, e.clientY)
      const id = subareaAt(grid, tile.x, tile.y)
      onSelect(id === selected ? 0 : id)
    }
    press.current = null
    setDragging(false)
  }

  const zoomButton = (factor: number) => {
    const r = box.current?.getBoundingClientRect()
    if (r) zoomAt(r.width / 2, r.height / 2, factor)
  }

  // Names, NPCs and creature looks keep their size at any zoom, so they're HTML on a layer that
  // only moves while panning; they're rendered for the tiles around the view (see MARK_CHUNK).
  const snap = (v: number, up: boolean) => (up ? Math.ceil(v / MARK_CHUNK) + 1 : Math.floor(v / MARK_CHUNK) - 1) * MARK_CHUNK
  const near: Near = {
    s: view.s,
    x0: snap(BOUNDS.xMin - view.x / view.s, false),
    y0: snap(BOUNDS.yMin - view.y / view.s, false),
    x1: snap(BOUNDS.xMin + (size.w - view.x) / view.s, true),
    y1: snap(BOUNDS.yMin + (size.h - view.y) / view.s, true),
  }

  // The floors above and below, so changing floor shows the next image straight away.
  useEffect(() => {
    const id = setTimeout(() => {
      for (const n of [z - 1, z + 1]) if (n >= 0 && n <= 15) new Image().src = `${TILES}/floor-${floorName(n)}-map.png`
    }, 1500)
    return () => clearTimeout(id)
  }, [z])

  // One cursor for the whole map, by what a click would do: drop an exiva cast, select (or clear)
  // the subarea under it, or nothing (an arrow; dragging pans, with a closed hand).
  const cursor = dragging ? 'grabbing' : exivaPicking ? 'crosshair' : hoverId ? 'pointer' : 'default'

  return (
    <div
      ref={box}
      className="map-view"
      data-cursor={cursor}
      onPointerDown={onPointerDown}
      // Stop the browser from starting a text selection (or image drag) when a drag leaves the map.
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('button')) e.preventDefault() }}
      onDragStart={(e) => e.preventDefault()}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => setHover(null)}
    >
      <div className="map-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
        <img
          src={`${TILES}/floor-${floorName(z)}-map.png`}
          width={BOUNDS.width}
          height={BOUNDS.height}
          alt={t('map.floorAlt', { z })}
          draggable={false}
          onError={() => setBroken(true)}
        />
        <canvas ref={progressCanvas} width={BOUNDS.width} height={BOUNDS.height} hidden={!areas || !shadeLayer || !(shade || progress)} />
        <canvas ref={borderCanvas} width={BOUNDS.width} height={BOUNDS.height} hidden={!areas} />
        <canvas ref={selectCanvas} className="map-selection" width={BOUNDS.width} height={BOUNDS.height} />
        <canvas ref={hoverCanvas} width={BOUNDS.width} height={BOUNDS.height} />
        <canvas ref={exivaCanvas} width={BOUNDS.width} height={BOUNDS.height} hidden={!exivaCasts.length} />
      </div>
      <div className="map-marks" aria-hidden="true">
        <div className="map-marks-layer" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          {areas && <Labels {...near} big={view.s < SUBAREA_LABELS_AT} selected={selected} />}
          {/* A highlighted creature's markers show alone, at any zoom and with creatures switched off. */}
          {(active || (showLooks && view.s >= LOOKS_AT)) && <SpawnSpots {...near} z={z} active={active} chId={chId} area={area} anywhere={!surface} open={card} />}
          {file && npcLayer && <Npcs {...near} z={z} all={showNpcs && view.s >= NPCS_AT} picked={npc} world={world} area={area} anywhere={!surface} />}
        </div>
      </div>
      {/* The card has buttons, so it sits outside the hidden marker layer, moving with it. */}
      <div className="map-marks">
        <div className="map-marks-layer" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          {(showLooks || active) && card && (
            <SpotCard
              {...near}
              z={z}
              id={card}
              viewX={view.x}
              width={size.w}
              active={active}
              chId={chId}
              onPickCreature={onPickCreature}
              onClose={closeCard}
            />
          )}
        </div>
      </div>
      <div className="map-zoom">
        <button className="btn" onClick={() => zoomButton(1.5)} aria-label={t('map.zoomIn')}>
          +
        </button>
        <button className="btn" onClick={() => zoomButton(1 / 1.5)} aria-label={t('map.zoomOut')}>
          −
        </button>
      </div>
      <div className="map-zoom map-floor-buttons">
        <button className="btn" onClick={() => onFloor(z - 1)} disabled={z <= 0} aria-label={t('map.floorUp')} title={t('map.floorUp')}>
          ▲
        </button>
        <button className="btn" onClick={() => onFloor(z + 1)} disabled={z >= 15} aria-label={t('map.floorDown')} title={t('map.floorDown')}>
          ▼
        </button>
      </div>
      {hover && (
        <span className="map-coords">
          {`${hover.x}, ${hover.y}, ${z}`}
          {hoverId ? ` · ${subName(hoverId)}` : ''}
        </span>
      )}
      {broken && <p className="map-broken">{t('map.imageFailed')}</p>}
    </div>
  )
}

/** The box around what was drawn on a canvas, so the next redraw clears only that. */
class Dirty {
  x0 = Infinity
  y0 = Infinity
  x1 = -Infinity
  y1 = -Infinity
  add(x: number, y: number, w: number, h: number) {
    this.x0 = Math.min(this.x0, x)
    this.y0 = Math.min(this.y0, y)
    this.x1 = Math.max(this.x1, x + w)
    this.y1 = Math.max(this.y1, y + h)
  }
  clear(ctx: CanvasRenderingContext2D) {
    if (this.x1 > this.x0) ctx.clearRect(this.x0, this.y0, this.x1 - this.x0, this.y1 - this.y0)
    this.x0 = this.y0 = Infinity
    this.x1 = this.y1 = -Infinity
  }
}

/** The tiles markers are rendered for, and the scale. */
type Near = { s: number; x0: number; y0: number; x1: number; y1: number }
const inNear = (n: Near, x: number, y: number) => x >= n.x0 && x < n.x1 && y >= n.y0 && y < n.y1
/** Where a tile's centre sits on the marker layer. */
const spot = (n: Near, x: number, y: number) => ({ left: (x - BOUNDS.xMin + 0.5) * n.s, top: (y - BOUNDS.yMin + 0.5) * n.s })

/** Area names when zoomed out, else the named subareas'. */
const Labels = memo(function Labels({ big, selected, ...n }: Near & { big: boolean; selected: number }) {
  const areas = useAreas()
  const labels = useMemo(
    () =>
      !areas
        ? []
        : big
        ? areas.areas.flatMap((a) => (a.label ? [{ id: a.id, name: a.name, at: a.label }] : []))
        : areas.subareas.flatMap((s) => {
            const at = isPlace(s) ? labelOf(s) : null
            return at ? [{ id: s.id, name: s.name, at }] : []
          }),
    [areas, big],
  )
  return (
    <>
      {labels.map((l) =>
        inNear(n, l.at[0], l.at[1]) ? (
          <span key={l.id} className={`map-label${big ? ' area' : l.id === selected ? ' on' : ''}`} style={spot(n, l.at[0], l.at[1])}>
            {l.name}
          </span>
        ) : null,
      )}
    </>
  )
})

/** NPCs on this floor (`all`), else only the picked one and the travelling traders (always: they're
 * news); with their look, else a dot. The other towns Yasir may be in are marked as maybes. The
 * selected subarea's (`area`) NPCs can be clicked to pick them; `anywhere` (underground), all. */
const Npcs = memo(function Npcs({
  z,
  all,
  picked,
  world,
  area,
  anywhere,
  ...n
}: Near & { z: number; all: boolean; picked: number | null; world: string; area: number; anywhere: boolean }) {
  const t = useT()
  const npcs = useMapNpcs(world) ?? []
  const pickedName = picked != null ? npcs[picked]?.name : undefined
  return (
    <>
      {npcs.map((p, i) => {
        if (p.z !== z || !(all || i === picked || p.traveler || p.name === pickedName) || !inNear(n, p.x, p.y)) return null
        const pick = anywhere || (area > 0 && p.sub === area)
        const cls = `${i === picked || (p.traveler && p.name === pickedName) ? ' on' : ''}${p.traveler ? ' traveler' : ''}${p.maybe && p.maybe > 1 ? ' maybe' : ''}${pick ? ' pick' : ''}`
        const title = p.traveler ? `${p.name} · ${travelerNote(t, p)}` : p.name
        const data = pick ? { 'data-npc': i } : {}
        return p.look ? (
          <span key={i} className={`map-npc-look${cls}`} style={spot(n, p.x, p.y)} title={title} {...data}>
            <NpcLook look={p.look} name={p.name} />
            {p.traveler && <span className="map-npc-name">{p.maybe && p.maybe > 1 ? `${p.name}?` : p.name}</span>}
          </span>
        ) : (
          <span key={i} className={`map-npc${cls}`} style={spot(n, p.x, p.y)} title={title} {...data} />
        )
      })}
    </>
  )
})

/** The creature a group's marker shows: the searched one, else (with a character) the most common
 * it hasn't finished, else the most common. */
function shownIn(g: SpawnGroup, active: string, done: ((k: string) => boolean) | null): string {
  return (g.list.find(([k]) => k === active) ?? (done && g.list.find(([k]) => !done(k))) ?? g.list[0]!)[0]
}

/** A marker per spawn group near the view (grouped for the zoom: closer in, fewer squares per group):
 * its creature's look and spawn count. With a creature highlighted, only its spawns are grouped and
 * shown, until it is cleared (in the panel or on its card); with a subarea selected, only the
 * markers inside it (underground: under it) show. The selected subarea's markers open a card (`SpotCard`) when
 * clicked; hovering any names its creatures. */
const SpawnSpots = memo(function SpawnSpots({
  z,
  active,
  chId,
  area,
  anywhere,
  open,
  ...n
}: Near & {
  z: number
  active: string
  chId: string
  /** The selected subarea (0: none): only its markers show, and only they can be clicked... */
  area: number
  /** ...unless anywhere (underground), where all can. */
  anywhere: boolean
  open: string | null
}) {
  const { spawns } = useSpawns()
  const { catalog } = useCatalogState()
  const file = useAreas()
  const progress = useProgress(chId)
  if (!spawns || !catalog || !file) return null
  const done = progress ? (k: string) => progress.of(k).status === 'done' : null
  const near = floorGroups(spawns, file, z, groupLevel(n.s), active).filter(
    (g) => (!area || g.sub === area) && g.x1 > n.x0 && g.x0 < n.x1 && g.y1 > n.y0 && g.y0 < n.y1,
  )
  if (near.length > MAX_SPOTS) return null
  const nameOf = (k: string) => catalog.index.bestiary.get(k)?.name ?? catalog.index.bosstiary.get(k)?.name ?? k
  return (
    <>
      {near.map((g) => {
        const shown = shownIn(g, active, done)
        const metric = catalog.index.bestiary.has(shown) ? 'bestiary' : 'bosstiary'
        const entry = catalog.index[metric].get(shown)
        if (!entry) return null
        const pick = anywhere || (area > 0 && g.sub === area)
        const allDone = !!done && g.list.every(([k]) => done(k))
        const on = !!active && g.list.some(([k]) => k === active)
        return (
          <span
            key={g.id}
            className={`map-look${on ? ' on' : ''}${allDone ? ' done' : ''}${pick ? ' pick' : ''}${g.id === open ? ' open' : ''}`}
            style={spot(n, g.at[0] - 0.5, g.at[1] - 0.5)}
            title={g.list.map(([k, m]) => `${nameOf(k)} ×${m}${done?.(k) ? ' ✓' : ''}`).join('\n')}
            {...(pick ? { 'data-group': g.id } : {})}
          >
            <CellArt metric={metric} entry={entry} still />
            <span className="map-look-count">{g.spawns > 99 ? '99+' : g.spawns}</span>
          </span>
        )
      })}
    </>
  )
})

/** An open marker's card, beside it (on its left near the map's right edge): how many spawns of how
 * many creatures, then each creature with the character's progress and its spawns there. Picking
 * one highlights where it spawns. */
function SpotCard({
  z,
  id,
  viewX,
  width,
  active,
  chId,
  onPickCreature,
  onClose,
  ...n
}: Near & {
  z: number
  id: string
  viewX: number
  width: number
  active: string
  chId: string
  onPickCreature: (key: string) => void
  onClose: () => void
}) {
  const t = useT()
  const { spawns } = useSpawns()
  const { catalog } = useCatalogState()
  const file = useAreas()
  const progress = useProgress(chId)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const g = spawns && file ? floorGroups(spawns, file, z, groupLevel(n.s), active).find((x) => x.id === id) : undefined
  if (!g || !catalog) return null
  const at = spot(n, g.at[0] - 0.5, g.at[1] - 0.5)
  const flip = at.left + viewX > width - 260
  return (
    <div className={`map-card${flip ? ' flip' : ''}`} style={at} role="dialog" aria-label={t('map.spotSpawns', { n: g.spawns })}>
      <div className="map-card-head">
        <b>{t('map.spotSpawns', { n: g.spawns })}</b>
        <span className="muted small">{t('map.spotKinds', { n: g.list.length })}</span>
        <button type="button" className="map-card-close" onClick={onClose} aria-label={t('common.close')}>
          ×
        </button>
      </div>
      <ul className="map-card-list">
        {g.list.map(([k, m]) => {
          const metric = catalog.index.bestiary.has(k) ? 'bestiary' : 'bosstiary'
          const entry = catalog.index[metric].get(k)
          if (!entry) return null
          return (
            <li key={k}>
              <button type="button" className="map-card-row" aria-pressed={k === active} onClick={() => onPickCreature(k)}>
                <span className="plan-sprite small-sprite">
                  <CellArt metric={metric} entry={entry} still />
                </span>
                <span className="map-card-name">{entry.name}</span>
                {progress && <CreatureStatus progress={progress} metric={metric} entry={entry} />}
                <span className="muted small num">×{m}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// The sprites keep their props while the map pans, so only their wrappers move.
const CellArt = memo(CreatureArt)
