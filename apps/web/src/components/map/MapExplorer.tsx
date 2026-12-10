/**
 * The world map, laid out like the game's Cyclopedia map: a side panel beside the map, with
 * character, floor and subarea on top and one tool at a time below (the bestiary by subarea
 * (./BestiaryList), bosses (./BossList), NPCs (./NpcList), Echo Wardens (./EchoList), exiva results
 * (./ExivaPanel)). The map draws only what the open tool is about: monsters for the bestiary, Echo
 * Wardens and exiva, boss pins for the bosstiary, NPCs for the NPCs tab. The Tools page's map and the map dialog (`MapDialog`)
 * both show it, keeping its state (`MapState`) in the URL or in the dialog.
 *
 * Floor images come from TibiaMaps (github.com/tibiamaps/tibia-map-data, MIT, made for hotlinking);
 * spawns and boss pins from `spawns.json`; areas, subareas and NPCs from `areas.json`.
 *
 * Subareas only exist on floors 0-7 (their shapes are the surface's): there a click selects one (it
 * blinks yellow, like the game client's) and the panel opens it. Monsters
 * show as a marker per group of spawns (`lib/spawnGroups.ts`); the selected subarea's markers open
 * a card with their monsters, and on the NPCs tab its NPCs can be picked. Underground, where there
 * are no shapes to click, every marker and NPC can be. With a
 * character, the bestiary tab dims the monsters it has finished (see `lib/mapProgress.ts`).
 */
import { EchoList } from './EchoList'
import { BestiaryList } from './BestiaryList'
import { BossList } from './BossList'
import { GROUND, floorLabel } from './floors'
import { SpawnPlaces } from './SpawnPlaces'
import { NpcList } from './NpcList'
import { NpcLook, npcHint, travelerNote } from './npcText'
import { MonsterStatus, useProgress } from './MonsterGroups'
import { ExivaPanel, NO_EXIVA, type ExivaState } from './ExivaPanel'
import { fitsAll, type Cast } from '../../lib/exiva'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MonsterArt } from '../LookSprite'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { useCatalogState } from '../../data/CatalogProvider'
import { useActiveCharacter } from '../../data/characters'
import { anchorOf, areaNameOf, boundsOf, findPlace, forEachRun, gridOf, isPlace, labelOf, subareaAt, subareaById, useAreas, type MapSubarea } from '../../data/areas'
import { useMapNpcs } from '../../data/mapNpcs'
import { bossFloor, busiestSquare, floorsOf, useSpawns, type BossPin, type SpawnSquare } from '../../data/spawns'
import { floorGroups, groupLevel, type SpawnGroup } from '../../lib/spawnGroups'
import { worldActivity } from '@tibia100/tibia-observer'
import { useObserverLive } from '../../observer/useObserver'
import { raidLabel } from '../../lib/observerLinks'
import { assetUrl } from '../../lib/paths'
import { useT } from '../../i18n'
import { floorImageUrl, MAP_BOUNDS } from '@tibia100/tibiamaps'

const BOUNDS = MAP_BOUNDS
export { GROUND } from './floors'
const MIN_SCALE = 0.2
/** The closest zoom: a tile is 16 px (half a game tile), so even a small subarea can fill the map. */
const MAX_SCALE = 16
const THAIS = { x: 32369, y: 32241 }
/** Below this scale the map names areas; at or above it, subareas. */
const SUBAREA_LABELS_AT = 1
/** NPC and monster looks show from this scale (a 16-tile spawn square is then 32 px). */
const NPCS_AT = 2
const LOOKS_AT = 0.5
/** Above this many spawn groups around the view, monster markers are left out. */
const MAX_SPOTS = 500
/** Markers are rendered for the view plus a margin, snapped to squares this many tiles wide, so
 * panning only moves their layer and re-renders them when the view crosses into a new square. */
const MARK_CHUNK = 64
/** The scale the map zooms to when centering on a search result. */
const FOCUS_SCALE = 2
/** Fitting a subarea to the map: the share of the view's width or height (whichever is tighter) it fills. */
const FIT_MARGIN = 0.8
/** A press that moves less than this (px) is a click. */
const CLICK_SLOP = 5

/**
 * What the map shows, as the page's URL keeps it: `c` monster key, `z` floor (null: not given, the
 * monster's busiest floor or the ground), `a` subarea id, `n` an NPC's name, `p` a place to find by
 * name (a subarea, else an area: a raid's), `ch` a saved character's id, `tab` the side panel's tool
 * (one at a time, so each gets the panel's full height).
 */
export type MapState = { c: string; z: number | null; a: number; n: string; p: string; tab: MapTab }
export type MapTab = 'bestiary' | 'bosses' | 'npcs' | 'echo' | 'exiva'
export const NO_MAP_STATE: MapState = { c: '', z: null, a: 0, n: '', p: '', tab: 'bestiary' }

type View = { x: number; y: number; s: number }
/** The tiles in view and the scale, reported once the map stops moving. */
type Viewport = { x0: number; y0: number; x1: number; y1: number; s: number }
/** A request to center the map; `n` makes each request new. With `fit` (tiles), the scale is the one
 * that fits that much of the map in view (it fills {@link FIT_MARGIN} of it, up to the closest zoom)
 * instead of `s`: only the map knows its size. */
type Focus = { x: number; y: number; s: number; n: number; fit?: { w: number; h: number } }
const EMPTY: SpawnSquare[] = []


export function MapExplorer({
  state,
  onChange,
}: {
  state: MapState
  /** Changes to `state`; `z: GROUND` is the ground floor (the page leaves it out of the URL). */
  onChange: (next: Partial<MapState>) => void
}) {
  const t = useT()
  const { catalog } = useCatalogState()
  const { spawns, failed } = useSpawns()
  const areas = useAreas()
  const character = useActiveCharacter()
  const world = character?.world.trim() ?? ''
  const npcs = useMapNpcs(world)
  const key = state.c
  const z = state.z ?? GROUND
  const onSurface = z <= (areas?.subareaFloor ?? GROUND)
  /** The NPC picked in the search, by its index in `npcs`. */
  const [npc, setNpc] = useState<number | null>(null)
  const [tradersOpen, setTradersOpen] = useState(false)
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
  const squares: SpawnSquare[] = (key && spawns?.monsters[key]) || EMPTY
  const floors = useMemo(() => floorsOf(squares), [squares])
  const cell = spawns?.cell ?? 16

  const found = areas && state.a ? subareaById(areas, state.a) : undefined
  const subarea = found?.origin ? found : null
  const selected = onSurface ? subarea : null
  const tradersSelected = tradersOpen && !state.a
  useEffect(() => {
    if (state.a) setTradersOpen(false)
  }, [state.a])
  const subQuery = typedSub?.for === state.a ? typedSub.text : (subarea?.name ?? '')

  /** Centers on a subarea, zoomed so all of it fits the map (see `Focus`). Falls back to its name's spot. */
  const fitSubarea = (s: MapSubarea) => {
    const b = boundsOf(s)
    if (b) return setFocus({ x: (b.x0 + b.x1 + 1) / 2, y: (b.y0 + b.y1 + 1) / 2, s: 1, fit: { w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, n: ++focusN.current })
    const at = labelOf(s)
    if (at) centerOn(at[0], at[1], Math.max(viewport?.s ?? 1, 1.5))
  }

  /** Centers on where `k` spawns most on floor `fz`. */
  const focusMonster = (k: string, fz: number) => {
    const spot = spawns?.monsters[k] && busiestSquare(spawns.monsters[k]!, fz, cell)
    if (spot) centerOn(spot[0] + cell / 2, spot[1] + cell / 2, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }

  const pickNpc = (i: number, center = true) => {
    const found = npcs?.[i]
    if (!found) return
    setNpc(i)
    update({ c: '', n: found.name, z: found.z })
    if (center) centerOn(found.x, found.y, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }

  // Opening a link: its NPC, else its monster (on the floor where it spawns most), else its place,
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
    if (key && !spawns.monsters[key] && spawns.bosses[key]) {
      if (state.tab !== 'bosses') update({ tab: 'bosses' })
      return goToBoss(key)
    }
    if (key) {
      const fz = state.z ?? floors[0]?.z ?? z
      if (fz !== z) update({ z: fz })
      focusMonster(key, fz)
      if (spawns.monsters[key]) return
    }
    const place = state.p ? findPlace(areas, state.p) : null
    if (place) {
      update({ p: '', a: place.subarea?.id ?? 0, z: GROUND })
      return place.subarea ? fitSubarea(place.subarea) : centerOn(place.at[0], place.at[1], 1)
    }
    if (subarea) fitSubarea(subarea)
    else centerOn(THAIS.x, THAIS.y, 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the opening view, once the map data is in; the URL state is read at that moment only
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
  const pickListed = (k: string) => (k === key ? update({ c: '' }) : highlightMonster(k))
  const highlightMonster = (k: string) => {
    setNpc(null)
    const on = spawns?.monsters[k] ? floorsOf(spawns.monsters[k]!) : []
    if (on.some((f) => f.z === z) || !on[0]) return update({ c: k, n: '' })
    update({ c: k, n: '', z: on[0].z })
    focusMonster(k, on[0].z)
  }

  /** Centres on a boss pin, on its floor. */
  const goToPin = (p: BossPin) => {
    if (p[2] !== z) update({ z: p[2] })
    centerOn(p[0] + 0.5, p[1] + 0.5, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }
  /** Centres on a boss: its first pin on this floor, else on the floor with the most. */
  const goToBoss = (k: string) => {
    const pins = spawns?.bosses[k] ?? []
    const fz = bossFloor(pins, state.z ?? z)
    const p = pins.find((x) => x[2] === fz)
    if (p) goToPin(p)
  }
  /** From the boss list or a pin: show that boss alone (again: all). */
  const pickBoss = (k: string) => {
    setNpc(null)
    if (k === key) return update({ c: '' })
    update({ c: k, n: '' })
    goToBoss(k)
  }

  /** Selects a subarea, going up to the surface when below it, and fits the map to it. */
  const pickSubarea = (id: number) => {
    update({ a: id, ...(onSurface ? {} : { z: GROUND }) })
    const s = areas && subareaById(areas, id)
    if (s) fitSubarea(s)
  }

  const typeSubarea = (name: string) => {
    if (!name.trim()) return update({ a: 0 })
    setTypedSub({ for: state.a, text: name })
  }

  // Echo Wardens are a character's.
  const tab: MapTab = state.tab === 'echo' && !character ? 'bestiary' : state.tab
  const tabs: MapTab[] = character ? ['bestiary', 'bosses', 'npcs', 'echo', 'exiva'] : ['bestiary', 'bosses', 'npcs', 'exiva']
  const tabLabel = (k: MapTab) =>
    k === 'bestiary'
      ? t('map.tabBestiary')
      : k === 'bosses'
      ? t('map.tabBosses')
      : k === 'npcs'
      ? t('map.tabNpcs')
      : k === 'echo'
      ? t('map.tabEcho')
      : t('exiva.title')

  // What the map draws for the open tab: monsters for the bestiary, Echo Wardens and exiva, boss
  // pins for the bosstiary, NPCs for theirs.
  const monsterLayer = tab !== 'npcs' && tab !== 'bosses'
  const bossLayer = tab === 'bosses'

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
  // Where the highlighted monster spawns (floor, then places), under the Bestiary filter.
  const monsterNote =
    key && spawns && areas ? (
      <SpawnPlaces
        spawns={spawns}
        areas={areas}
        monster={key}
        z={z}
        onFloor={(fz) => {
          update({ z: fz })
          focusMonster(key, fz)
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
          showLooks={monsterLayer && showLooks}
          npcLayer={tab === 'npcs'}
          tradersOnly={tab === 'npcs' && tradersSelected}
          active={monsterLayer || bossLayer ? key : ''}
          bossLayer={bossLayer}
          showBosses={showLooks}
          onPickMonster={pickListed}
          onPickBoss={pickBoss}
          onPickNpc={(i) => (i === npc ? clearNpc() : pickNpc(i, false))}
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
          exivaCasts={exiva.casts}
          exivaPicking={!!exiva.pending}
          onPickTile={(tile) =>
            setExiva((e) => (e.pending ? { casts: [...e.casts, { exiva: e.pending, from: [tile.x, tile.y, z] }], pending: null } : e))
          }
        />
        {tab === 'exiva' ? (
          <div className="map-list">
            <ExivaPanel state={exiva} onChange={setExiva} spawns={spawns} onPickMonster={pickListed} active={key} />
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
                onPickMonster={pickListed}
              />
            ) : (
              <p className="muted small">{t('common.loading')}</p>
            )}
          </section>
        ) : tab === 'bosses' ? (
          <section className="map-list map-section" aria-live="polite">
            {catalog && spawns ? (
              <BossList
                catalog={catalog}
                spawns={spawns}
                chId={character?.id ?? ''}
                active={key}
                z={z}
                viewport={viewport}
                onPick={pickBoss}
                display={{ label: t('map.looksChip'), on: showLooks, onChange: setShowLooks, hint: t('map.monsterLooks') }}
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
                tradersOpen={tradersSelected}
                onToggleTraders={() => {
                  if (tradersSelected) return setTradersOpen(false)
                  if (state.a) toggleArea(state.a)
                  setTradersOpen(true)
                }}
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
                onPickMonster={pickListed}
                onClearMonster={() => update({ c: '' })}
                monsterNote={monsterNote}
                clickHint={onSurface}
                display={{ label: t('map.looksChip'), on: showLooks, onChange: setShowLooks, hint: t('map.monsterLooks') }}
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
  tradersOnly,
  active,
  bossLayer,
  showBosses,
  onPickMonster,
  onPickBoss,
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
  exivaCasts,
  exivaPicking,
  onPickTile,
}: {
  z: number
  /** Outline and name the subareas (floors 0-7). */
  surface: boolean
  showNpcs: boolean
  /** Draw monster looks in the spawn squares. */
  showLooks: boolean
  /** Draw NPCs at all (all of them with `showNpcs`, else the picked one and the travellers). */
  npcLayer: boolean
  /** The Travelling traders group is selected: show only travelling traders on the map. */
  tradersOnly: boolean
  /** The searched monster, shown first in its squares (or, on the boss layer, the boss shown alone). */
  active: string
  /** Draw boss pins instead of spawns: every boss's (with `showBosses`), or the active one's. */
  bossLayer: boolean
  showBosses: boolean
  onPickMonster: (key: string) => void
  onPickBoss: (key: string) => void
  onPickNpc: (i: number) => void
  /** The subarea selected: on the surface only its monsters and NPCs can be clicked (a click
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
  /** The character whose progress to show ('' for none). */
  chId: string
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
  const selectCanvas = useRef<HTMLCanvasElement>(null)
  const exivaCanvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 0.5 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  /** The marker whose card is open (a spawn group or NPC), closed on another floor, subarea or pick. */
  const [card, setCard] = useState<{ kind: 'group'; id: string } | { kind: 'npc'; index: number } | null>(null)
  // Zooming regroups the markers, so an open card's group may be gone.
  const level = groupLevel(view.s).span
  useEffect(() => setCard(null), [z, area, showLooks, showNpcs, npcLayer, level, active, npc])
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
    const s = focus.fit
      ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(r.width / focus.fit.w, r.height / focus.fit.h) * FIT_MARGIN))
      : focus.s
    setView({ s, x: r.width / 2 - (focus.x - BOUNDS.xMin) * s, y: r.height / 2 - (focus.y - BOUNDS.yMin) * s })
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onViewport` is the parent's, new each render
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

  // The selection: filled yellow and blinking, so it is the only mark of the subarea picked.
  useEffect(() => {
    const ctx = selectCanvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    const sel = areas && selected ? areas.subareas.find((x) => x.id === selected) : null
    if (!sel) return
    ctx.fillStyle = 'rgba(255, 220, 60, 0.45)'
    forEachRun(sel, (x, y, len) => ctx.fillRect(x - BOUNDS.xMin, y - BOUNDS.yMin, len, 1))
  }, [areas, selected])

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
    const bossAt = click ? target.closest<HTMLElement>('[data-boss]') : null
    if (click && exivaPicking) onPickTile(tileAt(e.clientX, e.clientY))
    else if (bossAt) onPickBoss(bossAt.dataset.boss!)
    else if (group) {
      const id = group.dataset.group!
      setCard(card?.kind === 'group' && card.id === id ? null : { kind: 'group', id })
    } else if (npcAt) {
      const index = Number(npcAt.dataset.npc)
      setCard(card?.kind === 'npc' && card.index === index ? null : { kind: 'npc', index })
    }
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

  // Names, NPCs and monster looks keep their size at any zoom, so they're HTML on a layer that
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
      for (const n of [z - 1, z + 1]) if (n >= 0 && n <= 15) new Image().src = floorImageUrl(n, 'map')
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
          src={floorImageUrl(z, 'map')}
          width={BOUNDS.width}
          height={BOUNDS.height}
          alt={t('map.floorAlt', { z })}
          draggable={false}
          onError={() => setBroken(true)}
        />
        <canvas ref={selectCanvas} className="map-selection" width={BOUNDS.width} height={BOUNDS.height} />
        <canvas ref={exivaCanvas} width={BOUNDS.width} height={BOUNDS.height} hidden={!exivaCasts.length} />
      </div>
      <div className="map-marks" aria-hidden="true">
        <div className="map-marks-layer" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          {areas && <Labels {...near} big={view.s < SUBAREA_LABELS_AT} selected={selected} />}
          {/* A highlighted monster's markers show alone, at any zoom and with monsters switched off. */}
          {bossLayer && (active || (showBosses && view.s >= LOOKS_AT)) && <BossPins {...near} z={z} active={active} chId={chId} />}
          {!bossLayer && (active || (showLooks && view.s >= LOOKS_AT)) && (
            <SpawnSpots {...near} z={z} active={active} chId={chId} area={area} anywhere={!surface} open={card?.kind === 'group' ? card.id : null} />
          )}
          {file && npcLayer && (
            <Npcs
              {...near}
              z={z}
              all={showNpcs && (view.s >= NPCS_AT || (area > 0 && view.s >= LOOKS_AT))}
              picked={npc}
              tradersOnly={tradersOnly}
              world={world}
              area={area}
              anywhere={!surface}
              open={card?.kind === 'npc' ? card.index : null}
            />
          )}
          {/* Last, so a raid's marker shows over the monsters and NPCs where it is. */}
          {file && <RaidMarks {...near} world={world} />}
        </div>
      </div>
      {/* The card has buttons, so it sits outside the hidden marker layer, moving with it. */}
      <div className="map-marks">
        <div className="map-marks-layer" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          {!bossLayer && (showLooks || active) && card?.kind === 'group' && (
            <SpotCard
              {...near}
              z={z}
              id={card.id}
              viewX={view.x}
              width={size.w}
              active={active}
              chId={chId}
              onPickMonster={onPickMonster}
              onClose={closeCard}
            />
          )}
          {npcLayer && card?.kind === 'npc' && (
            <NpcCard
              {...near}
              index={card.index}
              world={world}
              viewX={view.x}
              width={size.w}
              picked={npc}
              onPickNpc={onPickNpc}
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

const RAID_ICON = assetUrl('images/icon-raid.png')

/**
 * The game's raid marker (its Cyclopedia map pins the client's `icon-raid.png`, unscaled, where the
 * server says a raid is) on each place a raid is on now on `world`, as Observer reports them: its
 * subarea once revealed, else its area; on every floor, like the names. Hovering names the raid.
 */
const RaidMarks = memo(function RaidMarks({ world, ...n }: Near & { world: string }) {
  const t = useT()
  const areas = useAreas()
  const { catalog } = useCatalogState()
  const { all } = useObserverLive()
  const marks = useMemo(() => {
    if (!areas || !world) return []
    const seen = new Set<string>()
    return worldActivity(all, world).flatMap((r) => {
      if (r.kind !== 'raid' || r.ended || r.startsAt || !r.area) return []
      const place = findPlace(areas, [r.area, r.subarea].filter(Boolean).join(' · '))
      const id = place && `${place.at[0]},${place.at[1]}`
      if (!place || !id || seen.has(id)) return []
      seen.add(id)
      const name = catalog ? raidLabel(catalog, r) : r.detail || r.title
      return [{ id, at: place.at, title: `${t('world.raidOnNow')}: ${name}` }]
    })
  }, [areas, world, all, catalog, t])
  return (
    <>
      {marks.map((m) =>
        inNear(n, m.at[0], m.at[1]) ? <img key={m.id} className="map-raid" src={RAID_ICON} alt="" title={m.title} draggable={false} style={spot(n, m.at[0], m.at[1])} /> : null,
      )}
    </>
  )
})

/** NPCs on this floor (`all`), else only the picked one and the travelling traders (always: they're
 * news, and selecting a subarea never hides them); with their look, else a dot. The other towns Yasir
 * may be in are marked as maybes. Like `SpawnSpots`, picking an NPC shows it alone and selecting a
 * subarea (`area`) shows only its NPCs (and the travelling traders).
 * The selected subarea's NPCs (and the picked one) can be clicked to pick or clear them; `anywhere`
 * (underground), all. */
const Npcs = memo(function Npcs({
  z,
  all,
  picked,
  tradersOnly,
  world,
  area,
  anywhere,
  open,
  ...n
}: Near & { z: number; all: boolean; picked: number | null; tradersOnly: boolean; world: string; area: number; anywhere: boolean; open: number | null }) {
  const t = useT()
  const npcs = useMapNpcs(world) ?? []
  const pickedName = picked != null ? npcs[picked]?.name : undefined
  return (
    <>
      {npcs.map((p, i) => {
        const isPicked = picked != null && (i === picked || (p.traveler && p.name === pickedName))
        if (p.z !== z || !inNear(n, p.x, p.y)) return null
        if (picked != null ? !isPicked : tradersOnly ? !p.traveler : (area > 0 && p.sub !== area && !p.traveler) || !(all || p.traveler)) return null
        const pick = anywhere || isPicked || (tradersOnly && !!p.traveler) || (area > 0 && p.sub === area)
        const cls = `${isPicked ? ' on' : ''}${p.traveler ? ' traveler' : ''}${p.maybe && p.maybe > 1 ? ' maybe' : ''}${pick ? ' pick' : ''}${i === open ? ' open' : ''}`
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

/** The monster a group's marker shows: the searched one, else (with a character) the most common
 * it hasn't finished, else the most common. */
function shownIn(g: SpawnGroup, active: string, done: ((k: string) => boolean) | null): string {
  return (g.list.find(([k]) => k === active) ?? (done && g.list.find(([k]) => !done(k))) ?? g.list[0]!)[0]
}

/** A marker per spawn group near the view (grouped for the zoom: closer in, fewer squares per group):
 * its monster's look and spawn count. With a monster highlighted, only its spawns are grouped and
 * shown, until it is cleared (in the panel or on its card); with a subarea selected, only the
 * markers inside it (underground: under it) show. The selected subarea's markers open a card (`SpotCard`) when
 * clicked; hovering any names its monsters. */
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

/** Boss pins on this floor near the view: every boss's, or only `active`'s. Each shows the boss's
 * look (faded once the character has it at Mastery), names it on hover, and picks it when clicked. */
const BossPins = memo(function BossPins({ z, active, chId, ...n }: Near & { z: number; active: string; chId: string }) {
  const { spawns } = useSpawns()
  const { catalog } = useCatalogState()
  const progress = useProgress(chId)
  if (!spawns || !catalog) return null
  const keys = active ? [active] : Object.keys(spawns.bosses)
  return (
    <>
      {keys.flatMap((k) => {
        const entry = catalog.index.bosstiary.get(k)
        if (!entry) return []
        const done = progress?.of(k).status === 'done'
        return (spawns.bosses[k] ?? []).map((p, i) =>
          p[2] === z && inNear(n, p[0], p[1]) ? (
            <span
              key={`${k}:${i}`}
              className={`map-look map-boss pick${k === active ? ' on' : ''}${done ? ' done' : ''}`}
              style={spot(n, p[0], p[1])}
              title={entry.name}
              data-boss={k}
            >
              <CellArt metric="bosstiary" entry={entry} still />
            </span>
          ) : null,
        )
      })}
    </>
  )
})

/** Shared shell for an open marker's card (beside it, flipped left near the map's right edge). */
function MapCard({
  at,
  viewX,
  width,
  label,
  title,
  subtitle,
  onClose,
  children,
}: {
  at: { left: number; top: number }
  viewX: number
  width: number
  label: string
  title: ReactNode
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const t = useT()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const flip = at.left + viewX > width - 260
  return (
    <div className={`map-card${flip ? ' flip' : ''}`} style={at} role="dialog" aria-label={label}>
      <div className="map-card-head">
        <b>{title}</b>
        {subtitle && <span className="muted small">{subtitle}</span>}
        <button type="button" className="map-card-close" onClick={onClose} aria-label={t('common.close')}>
          ×
        </button>
      </div>
      <ul className="map-card-list">{children}</ul>
    </div>
  )
}

/** An open spawn marker's card: how many spawns of how many monsters, then each monster with the
 * character's progress and its spawns there. Picking one highlights where it spawns. */
function SpotCard({
  z,
  id,
  viewX,
  width,
  active,
  chId,
  onPickMonster,
  onClose,
  ...n
}: Near & {
  z: number
  id: string
  viewX: number
  width: number
  active: string
  chId: string
  onPickMonster: (key: string) => void
  onClose: () => void
}) {
  const t = useT()
  const { spawns } = useSpawns()
  const { catalog } = useCatalogState()
  const file = useAreas()
  const progress = useProgress(chId)
  const g = spawns && file ? floorGroups(spawns, file, z, groupLevel(n.s), active).find((x) => x.id === id) : undefined
  if (!g || !catalog) return null
  const label = t('map.spotSpawns', { n: g.spawns })
  return (
    <MapCard
      at={spot(n, g.at[0] - 0.5, g.at[1] - 0.5)}
      viewX={viewX}
      width={width}
      label={label}
      title={label}
      subtitle={t('map.spotKinds', { n: g.list.length })}
      onClose={onClose}
    >
      {g.list.map(([k, m]) => {
        const metric = catalog.index.bestiary.has(k) ? 'bestiary' : 'bosstiary'
        const entry = catalog.index[metric].get(k)
        if (!entry) return null
        return (
          <li key={k}>
            <button type="button" className="map-card-row" aria-pressed={k === active} onClick={() => onPickMonster(k)}>
              <span className="plan-sprite small-sprite">
                <CellArt metric={metric} entry={entry} still />
              </span>
              <span className="map-card-name">{entry.name}</span>
              {progress && <MonsterStatus progress={progress} metric={metric} entry={entry} />}
              <span className="muted small num">×{m}</span>
            </button>
          </li>
        )
      })}
    </MapCard>
  )
}

/** An open NPC marker's card, using the same `MapCard` shell and row interaction as `SpotCard`. */
function NpcCard({
  index,
  world,
  viewX,
  width,
  picked,
  onPickNpc,
  onClose,
  ...n
}: Near & {
  index: number
  world: string
  viewX: number
  width: number
  picked: number | null
  onPickNpc: (i: number) => void
  onClose: () => void
}) {
  const t = useT()
  const npcs = useMapNpcs(world)
  const file = useAreas()
  const p = npcs?.[index]
  if (!p) return null
  const where = npcHint(t, p) ?? (p.sub && file ? subareaById(file, p.sub)?.name : undefined) ?? t('map.floorShort', { z: p.z })
  return (
    <MapCard at={spot(n, p.x, p.y)} viewX={viewX} width={width} label={p.name} title={t('map.tagNpc')} subtitle={where} onClose={onClose}>
      <li>
        <button type="button" className="map-card-row" aria-pressed={index === picked} onClick={() => onPickNpc(index)}>
          <span className="plan-sprite small-sprite">{p.look ? <NpcLook look={p.look} name={p.name} /> : <span className="map-npc static" />}</span>
          <span className="map-card-name">{p.name}</span>
          <span className="muted small num">{t('map.floorShort', { z: p.z })}</span>
        </button>
      </li>
    </MapCard>
  )
}

// The sprites keep their props while the map pans, so only their wrappers move.
const CellArt = memo(MonsterArt)
