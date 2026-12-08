/**
 * The world map, laid out like the game's Cyclopedia map: a side panel (search, floor, subarea,
 * markers, a character, and the creatures of the selected subarea, of what is in view, or the
 * character's best hunting spots) beside the map. The `/map` page and the map dialog (`MapDialog`)
 * both show it, keeping its state (`MapState`) in the URL or in the dialog.
 *
 * Floor images come from TibiaMaps (github.com/tibiamaps/tibia-map-data, MIT, made for hotlinking);
 * spawns from `spawns.json`; areas, subareas and NPCs from `areas.json`.
 *
 * Subareas only exist on floors 0-7 (their shapes are the surface's): there the map outlines them,
 * a click selects one and the panel lists its creatures. Below, the panel lists what is in view.
 * With a character, the map shades subareas by the charm points they still hold for it, dims the
 * creatures it has finished, and ranks hunting spots (see `lib/mapProgress.ts`).
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { CreatureArt, LookSprite } from '../LookSprite'
import { SearchCombo, type ComboOption } from '../SearchCombo'
import { useCatalogState } from '../../data/CatalogProvider'
import { useCharacters, type Character } from '../../data/characters'
import { creaturesIn, findPlace, forEachBorderTile, forEachRun, gridOf, isPlace, labelOf, subareaAt, useAreas } from '../../data/areas'
import { useMapNpcs, type MapNpcSpot } from '../../data/mapNpcs'
import { busiestSquare, floorsOf, useSpawns, type SpawnSquare, type SpawnsFile } from '../../data/spawns'
import { huntingSpots, mapProgress, subareaPoints, type CreatureState, type HuntingSpot, type MapProgress } from '../../lib/mapProgress'
import { creatureLook } from '../../lib/outfitRender'
import { formatHours } from '../../lib/planner'
import { fmt, useT } from '../../i18n'

const TILES = 'https://tibiamaps.github.io/tibia-map-data'
/** TibiaMaps' `bounds.json`: the floor images' top-left tile and size (1 px per tile). */
const BOUNDS = { xMin: 31744, yMin: 30976, width: 2560, height: 2048 }
export const GROUND = 7
const MIN_SCALE = 0.2
const MAX_SCALE = 8
const THAIS = { x: 32369, y: 32241 }
/** Below this scale the map names areas; at or above it, subareas. */
const SUBAREA_LABELS_AT = 1
/** NPC and creature looks show from this scale (a 16-tile spawn square is then 32 px). */
const NPCS_AT = 2
const LOOKS_AT = 2
/** Above this many spawn squares around the view, creature looks are left out. */
const MAX_LOOK_CELLS = 900
/** Markers are rendered for the view plus a margin, snapped to squares this many tiles wide, so
 * panning only moves their layer and re-renders them when the view crosses into a new square. */
const MARK_CHUNK = 64
/** The scale the map zooms to when centering on a search result. */
const FOCUS_SCALE = 2
/** "In view" lists creatures only when the view is at most this many tiles across. */
const IN_VIEW_MAX_TILES = 640
/** Hunting spots listed at first, and added per "show more". */
const SPOTS_PAGE = 15
/** A press that moves less than this (px) is a click. */
const CLICK_SLOP = 5
const floorName = (z: number) => String(z).padStart(2, '0')

/**
 * What the map shows, as the page's URL keeps it: `c` creature key, `z` floor (null: not given, the
 * creature's busiest floor or the ground), `a` subarea id, `n` an NPC's name, `p` a place to find by
 * name (a subarea, else an area: a raid's), `ch` a saved character's id, `tab` the panel's list.
 */
export type MapState = { c: string; z: number | null; a: number; n: string; p: string; ch: string; tab: MapTab }
export type MapTab = 'creatures' | 'spots'
export const NO_MAP_STATE: MapState = { c: '', z: null, a: 0, n: '', p: '', ch: '', tab: 'creatures' }

type View = { x: number; y: number; s: number }
/** The tiles in view and the scale, reported once the map stops moving. */
type Viewport = { x0: number; y0: number; x1: number; y1: number; s: number }
/** A request to center the map; `n` makes each request new. */
type Focus = { x: number; y: number; s: number; n: number }
/** A search suggestion: a bestiary creature, a boss or an NPC (by its index in `useMapNpcs`). */
type SearchOption = ComboOption & ({ kind: 'bestiary' | 'bosstiary'; key: string } | { kind: 'npc'; npc: number; look?: number[] })
const EMPTY: SpawnSquare[] = []

/** The character's map progress, or null without one (read through here, not passed down: see below). */
function useProgress(chId: string): MapProgress | null {
  const { catalog } = useCatalogState()
  const character = useCharacters().find((c) => c.id === chId)
  return catalog && character ? mapProgress(catalog, character) : null
}

const floorLabel = (t: ReturnType<typeof useT>, z: number) =>
  z === GROUND ? t('map.ground', { z }) : z < GROUND ? t('map.above', { z, n: GROUND - z }) : t('map.below', { z, n: z - GROUND })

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
  const characters = useCharacters()
  const character: Character | null = characters.find((c) => c.id === state.ch) ?? null
  const world = character?.world.trim() ?? ''
  const npcs = useMapNpcs(world)
  const key = state.c
  const z = state.z ?? GROUND
  const onSurface = z <= (areas?.subareaFloor ?? GROUND)
  const [query, setQuery] = useState('')
  /** The NPC picked in the search, by its index in `npcs`. */
  const [npc, setNpc] = useState<number | null>(null)
  const [showNpcs, setShowNpcs] = useState(true)
  const [showLooks, setShowLooks] = useState(true)
  const [subQuery, setSubQuery] = useState('')
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const focusN = useRef(0)
  const centerOn = (x: number, y: number, s: number) => setFocus({ x, y, s, n: ++focusN.current })
  const update = onChange

  // Creatures and bosses that spawn somewhere, then NPCs (the same name can stand in several places,
  // so each NPC names its subarea or floor; the travelling ones say where they are and since when).
  const searchOptions = useMemo((): SearchOption[] => {
    if (!catalog || !spawns) return []
    const list: SearchOption[] = []
    for (const kind of ['bestiary', 'bosstiary'] as const)
      for (const e of catalog[kind])
        if (spawns.spawns[e.key]) list.push({ id: `${kind}:${e.key}`, label: e.name, kind, key: e.key, tag: kind === 'bosstiary' ? t('map.tagBoss') : undefined })
    const subName = new Map(areas?.subareas.map((s) => [s.id, s.name]))
    npcs?.forEach((n, i) =>
      list.push({
        id: `npc:${i}`,
        label: n.name,
        kind: 'npc',
        npc: i,
        look: n.look,
        tag: t('map.tagNpc'),
        hint: npcHint(t, n) ?? subName.get(n.sub) ?? t('map.floorShort', { z: n.z }),
      }),
    )
    return list.sort((a, b) => a.label.localeCompare(b.label))
  }, [catalog, spawns, areas, npcs, t])
  const subareaOptions = useMemo((): (ComboOption & { sub: number })[] => {
    if (!areas) return []
    const areaName = new Map(areas.areas.map((a) => [a.id, a.name]))
    const seen = new Set<string>()
    return areas.subareas
      .filter((s) => isPlace(s) && !seen.has(s.name) && seen.add(s.name))
      .map((s) => ({ id: String(s.id), sub: s.id, label: s.name, hint: areaName.get(s.area) }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [areas])
  const nameOf = (k: string) => catalog?.index.bestiary.get(k)?.name ?? catalog?.index.bosstiary.get(k)?.name
  const squares: SpawnSquare[] = (key && spawns?.spawns[key]) || EMPTY
  const floors = useMemo(() => floorsOf(squares), [squares])
  const cell = spawns?.cell ?? 16

  const subarea = areas?.subareas.find((s) => s.id === state.a && s.origin) ?? null
  const selected = onSurface ? subarea : null

  useEffect(() => {
    if (npc == null) setQuery(key ? (nameOf(key) ?? '') : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, catalog, npc])
  useEffect(() => setSubQuery(subarea?.name ?? ''), [subarea?.id])

  /** Centers on where `k` spawns most on floor `fz`. */
  const focusCreature = (k: string, fz: number) => {
    const spot = spawns?.spawns[k] && busiestSquare(spawns.spawns[k]!, fz, cell)
    if (spot) centerOn(spot[0] + cell / 2, spot[1] + cell / 2, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }

  const pickNpc = (i: number) => {
    const found = npcs?.[i]
    if (!found) return
    setNpc(i)
    setQuery(found.name)
    update({ c: '', n: found.name, z: found.z })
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
      if (i >= 0) return pickNpc(i)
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

  const pick = (o: SearchOption) => {
    setQuery(o.label)
    if (o.kind === 'npc') return pickNpc(o.npc)
    if (!spawns?.spawns[o.key]) return
    setNpc(null)
    const top = floorsOf(spawns.spawns[o.key]!)[0]?.z ?? GROUND
    update({ c: o.key, n: '', z: top })
    focusCreature(o.key, top)
  }
  const clearSearch = () => {
    setNpc(null)
    setQuery('')
    update({ c: '', n: '' })
  }

  /** From the list: highlight where it spawns, staying on this floor when it spawns here. */
  const pickListed = (k: string) => {
    setNpc(null)
    if (k === key) return update({ c: '' })
    const on = spawns?.spawns[k] ? floorsOf(spawns.spawns[k]!) : []
    if (on.some((f) => f.z === z) || !on[0]) return update({ c: k, n: '' })
    update({ c: k, n: '', z: on[0].z })
    focusCreature(k, on[0].z)
  }

  /** Selects a subarea, going up to the surface when below it, and centers on it. */
  const pickSubarea = (id: number) => {
    update({ a: id, ...(onSurface ? {} : { z: GROUND }) })
    const s = areas?.subareas.find((x) => x.id === id)
    const label = s && labelOf(s)
    if (label) centerOn(label[0], label[1], Math.max(viewport?.s ?? 1, 1.5))
  }

  const typeSubarea = (name: string) => {
    setSubQuery(name)
    if (!name.trim()) update({ a: 0 })
  }

  /** A hunting spot: its floor, its subarea when it has a shape there, centered on its busiest square. */
  const goToSpot = (s: HuntingSpot) => {
    const shaped = s.z <= (areas?.subareaFloor ?? GROUND) && areas?.subareas.some((x) => x.id === s.sub && x.origin)
    update({ z: s.z, a: shaped ? s.sub : 0 })
    centerOn(s.at[0] + cell / 2, s.at[1] + cell / 2, Math.max(viewport?.s ?? 0, FOCUS_SCALE))
  }

  const listed = useMemo((): { title: string; sub?: string; list: [string, number][] | null } => {
    if (selected) return { title: selected.name, sub: areas?.areas.find((a) => a.id === selected.area)?.name, list: selected.creatures }
    if (!spawns || !viewport) return { title: t('map.inView'), list: [] }
    if (viewport.x1 - viewport.x0 > IN_VIEW_MAX_TILES) return { title: t('map.inView'), list: null }
    return { title: t('map.inView'), list: creaturesIn(spawns, z, viewport.x0, viewport.y0, viewport.x1, viewport.y1) }
  }, [selected, spawns, viewport, z, areas, t])
  const tab = character ? state.tab : 'creatures'
  const mine = characters.filter((c) => c.source.kind !== 'shared')
  const shared = characters.filter((c) => c.source.kind === 'shared')

  return (
    <div className="map-explorer">
      {failed && <p className="muted">{t('map.failed')}</p>}
      <div className="map-page">
        <div className="map-tools">
          <section className="map-section">
            <SearchCombo
              value={query}
              onInput={(text) => {
                setQuery(text)
                if (!text.trim()) clearSearch()
              }}
              onPick={pick}
              onClear={clearSearch}
              options={searchOptions}
              icon={(o) => <SearchArt option={o} />}
              placeholder={spawns ? t('map.search') : t('common.loading')}
              label={t('map.searchLabel')}
              clearLabel={t('map.clear')}
              disabled={!spawns}
            />
            {key && spawns && (
              <p className="muted small map-floors">
                {floors.length === 0
                  ? t('map.noSpawns')
                  : <>
                      {t('map.spawnsOn')}{' '}
                      {floors.map((f) => (
                        <button
                          key={f.z}
                          className="chip"
                          aria-pressed={f.z === z}
                          onClick={() => {
                            update({ z: f.z })
                            focusCreature(key, f.z)
                          }}
                        >
                          {t('map.floorCount', { z: f.z, n: fmt(f.n) })}
                        </button>
                      ))}
                    </>}
              </p>
            )}
            {npc != null && npcs?.[npc]?.traveler && <p className="muted small map-floors">{travelerNote(t, npcs[npc]!)}</p>}
          </section>
          <section className="map-section map-fields">
            {characters.length > 0 && (
              <div className="map-field">
                <label htmlFor="map-character">{t('map.character')}</label>
                <select
                  id="map-character"
                  className="input select"
                  value={character?.id ?? ''}
                  onChange={(e) => update({ ch: e.target.value })}
                >
                  <option value="">{t('map.noCharacter')}</option>
                  {mine.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  {shared.length > 0 && (
                    <optgroup label={t('map.sharedCharacters')}>
                      {shared.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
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
            <div className="map-field">
              <span>{t('map.subarea')}</span>
              <SearchCombo
                value={subQuery}
                onInput={typeSubarea}
                onPick={(o) => {
                  setSubQuery(o.label)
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
            <label className="map-check">
              <input type="checkbox" checked={showLooks} onChange={(e) => setShowLooks(e.target.checked)} />
              {t('map.creatureLooks')}
            </label>
            <label className="map-check">
              <input type="checkbox" checked={showNpcs} onChange={(e) => setShowNpcs(e.target.checked)} />
              {t('map.npcs')}
            </label>
            {/* Shown on every floor (the shading is the surface's), so changing floor doesn't move the list. */}
            {character && <p className="muted small map-legend">{t('map.shadeLegend', { name: character.name })}</p>}
          </section>
        </div>
        <MapView
          z={z}
          squares={squares}
          cell={cell}
          surface={onSurface}
          showNpcs={showNpcs}
          showLooks={showLooks}
          active={key}
          onPickCreature={pickListed}
          selected={selected?.id ?? 0}
          onSelect={(id) => update({ a: id })}
          focus={focus}
          onViewport={setViewport}
          onFloor={(fz) => update({ z: fz })}
          npc={npc}
          world={world}
          chId={character?.id ?? ''}
        />
        <section className="map-list map-section" aria-live="polite">
          {/* The selected subarea heads both lists: the creatures there, or spots to hunt around it. */}
          {selected && (
            <h2 className="map-list-title">
              {selected.name}
              {listed.sub && <span className="muted"> · {listed.sub}</span>}
              <button type="button" className="btn btn-sm" onClick={() => update({ a: 0 })}>
                {t('map.clear')}
              </button>
            </h2>
          )}
          {character && (
            <div className="seg map-tabs" role="group" aria-label={t('map.listLabel')}>
              {(['creatures', 'spots'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={tab === k} onClick={() => update({ tab: k })}>
                  {k === 'creatures' ? t('map.tabCreatures') : t('map.tabSpots')}
                </button>
              ))}
            </div>
          )}
          {tab === 'spots' && character ? (
            <HuntingSpots chId={character.id} onGo={goToSpot} />
          ) : (
            <>
              {!selected && <h2 className="map-list-title">{listed.title}</h2>}
              {!selected && onSurface && <p className="muted small">{t('map.clickHint')}</p>}
              {listed.list === null ? (
                <p className="muted small">{t('map.zoomInToList')}</p>
              ) : listed.list.length === 0 ? (
                <p className="muted small">{spawns ? t('map.noneHere') : t('common.loading')}</p>
              ) : (
                <CreatureGroups list={listed.list} active={key} onPick={pickListed} chId={character?.id ?? ''} />
              )}
            </>
          )}
        </section>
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

/** Where a travelling NPC is, in a few words, for search hints; null for the others. */
function npcHint(t: ReturnType<typeof useT>, n: MapNpcSpot): string | null {
  if (n.traveler === 'rashid') return t('map.rashidHint', { town: n.town ?? '' })
  if (n.traveler === 'yasir') return n.maybe && n.maybe > 1 ? t('map.yasirMaybe', { town: n.town ?? '' }) : t('map.yasirHint', { town: n.town ?? '' })
  return null
}

/** What the panel says about a travelling NPC once picked. */
function travelerNote(t: ReturnType<typeof useT>, n: MapNpcSpot): string {
  if (n.traveler === 'rashid') return t('map.rashidNote', { town: n.town ?? '' })
  return n.maybe && n.maybe > 1 ? t('map.yasirNoteMaybe', { n: n.maybe }) : t('map.yasirNote', { town: n.town ?? '' })
}

// Components below read the big data (areas, catalog) from their hooks rather than taking it as
// props: React's development build logs changed props by walking them, which froze the page.

/** A search suggestion's picture: the creature's or the NPC's look, else a dot. */
function SearchArt({ option }: { option: SearchOption }) {
  const { catalog } = useCatalogState()
  if (option.kind === 'npc') return option.look ? <NpcLook look={option.look} name={option.label} /> : <span className="map-npc static" />
  const entry = catalog?.index[option.kind].get(option.key)
  return entry ? <CreatureArt metric={option.kind} entry={entry} still /> : null
}

/** The listed creatures as the Cyclopedia groups them: common, rare (TibiaWiki "Very Rare"), bosses. */
function CreatureGroups({
  list,
  active,
  onPick,
  chId,
}: {
  list: [string, number][]
  active: string
  onPick: (key: string) => void
  /** The character whose progress to mark ('' for none). */
  chId: string
}) {
  const t = useT()
  const { catalog } = useCatalogState()
  const progress = useProgress(chId)
  if (!catalog) return null
  const groups: { title: string; metric: 'bestiary' | 'bosstiary'; items: [string, number][] }[] = [
    { title: t('map.common'), metric: 'bestiary', items: [] },
    { title: t('map.rare'), metric: 'bestiary', items: [] },
    { title: t('map.bosses'), metric: 'bosstiary', items: [] },
  ]
  for (const item of list) {
    const b = catalog.index.bestiary.get(item[0])
    if (b) groups[b.rare ? 1 : 0]!.items.push(item)
    else if (catalog.index.bosstiary.has(item[0])) groups[2]!.items.push(item)
  }
  return (
    <>
      {groups
        .filter((g) => g.items.length)
        .map((g) => (
          <div key={g.title} className="map-group">
            <h3 className="map-group-title">{g.title}</h3>
            <ul className="map-creatures">
              {g.items.map(([k, n]) => {
                const entry = catalog.index[g.metric].get(k)!
                const st = progress?.of(k)
                const gain = progress?.plan.get(k)?.gain
                return (
                  <li key={k}>
                    <button
                      className={`map-creature${st ? ` ${st.status}` : ''}`}
                      aria-pressed={k === active}
                      onClick={() => onPick(k)}
                      title={[t('map.spawnCount', { n: fmt(n) }), st && stateText(t, st)].filter(Boolean).join(' · ')}
                    >
                      <span className="plan-sprite small-sprite">
                        <CreatureArt metric={g.metric} entry={entry} still />
                      </span>
                      <span className="map-creature-name">
                        {entry.name}
                        {st && <ProgressMark state={st} />}
                      </span>
                      {gain != null && g.metric === 'bestiary' ? (
                        <span className="gain-inline small">+{fmt(gain)}</span>
                      ) : (
                        <span className="muted small">{fmt(n)}</span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
    </>
  )
}

/** A creature's progress in words: "Finished", "Step 2 of 4 (312 kills)", "Not started". */
function stateText(t: ReturnType<typeof useT>, st: CreatureState): string {
  if (st.status === 'done') return t('map.stateDone')
  if (st.status === 'none') return t('map.stateNone')
  const step = t('map.stateStep', { step: st.step, max: st.max })
  return st.kills != null ? `${step} (${t('map.stateKills', { n: fmt(st.kills) })})` : step
}

/** A check when finished, the steps when started, nothing when not started. */
function ProgressMark({ state }: { state: CreatureState }) {
  if (state.status === 'none') return null
  if (state.status === 'done') return <span className="map-mark done" aria-hidden="true">✓</span>
  return (
    <span className="map-mark started" aria-hidden="true">
      {state.step}/{state.max}
    </span>
  )
}

/** The character's hunting spots, best charm points per hour first; a click goes there. */
function HuntingSpots({ chId, onGo }: { chId: string; onGo: (s: HuntingSpot) => void }) {
  const t = useT()
  const { catalog } = useCatalogState()
  const { spawns } = useSpawns()
  const areas = useAreas()
  const progress = useProgress(chId)
  const [limit, setLimit] = useState(SPOTS_PAGE)
  const spots = useMemo(
    () => (spawns && areas && progress ? huntingSpots(spawns, gridOf(areas), progress) : null),
    [spawns, areas, progress],
  )
  if (!spots || !catalog || !areas || !progress) return <p className="muted small">{t('common.loading')}</p>
  if (!spots.length) return <p className="muted small">{t('map.spotsNone', { name: progress.character.name })}</p>
  const subName = new Map(areas.subareas.map((s) => [s.id, s.name]))
  return (
    <>
      <ol className="map-spots">
        {spots.slice(0, limit).map((s) => (
          <li key={`${s.sub}:${s.z}:${s.at.join()}`}>
            <button type="button" className="map-spot" onClick={() => onGo(s)}>
              <span className="map-spot-head">
                <b>{(s.sub && subName.get(s.sub)) || t('map.unnamedSpot', { x: s.at[0], y: s.at[1] })}</b>
                <span className="muted small">{t('map.floorShort', { z: s.z })}</span>
                <span className="gain-inline small">+{fmt(s.gain)}</span>
              </span>
              <span className="map-spot-looks">
                {s.creatures.slice(0, 6).map((c) => {
                  const entry = catalog.index.bestiary.get(c.key)
                  return entry ? (
                    <span key={c.key} className="map-spot-look" title={`${entry.name} · +${c.item.gain} · ${c.item.effort}`}>
                      <CreatureArt metric="bestiary" entry={entry} still />
                    </span>
                  ) : null
                })}
                {s.creatures.length > 6 && <span className="muted small">+{s.creatures.length - 6}</span>}
              </span>
              <span className="muted small">
                {t('map.spotMeta', { n: s.creatures.length, time: formatHours(s.hours) })}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {spots.length > limit && (
        <button type="button" className="btn btn-sm" onClick={() => setLimit((l) => l + SPOTS_PAGE)}>
          {t('map.spotsMore', { n: spots.length - limit })}
        </button>
      )}
    </>
  )
}

function MapView({
  z,
  squares,
  cell,
  surface,
  showNpcs,
  showLooks,
  active,
  onPickCreature,
  selected,
  onSelect,
  focus,
  onViewport,
  onFloor,
  npc,
  world,
  chId,
}: {
  z: number
  squares: SpawnSquare[]
  cell: number
  /** Outline and name the subareas (floors 0-7). */
  surface: boolean
  showNpcs: boolean
  /** Draw creature looks in the spawn squares. */
  showLooks: boolean
  /** The searched creature, shown first in its squares. */
  active: string
  onPickCreature: (key: string) => void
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
}) {
  const t = useT()
  const file = useAreas()
  const areas = surface ? file : null
  const grid = file ? gridOf(file) : null
  const box = useRef<HTMLDivElement>(null)
  const spawnCanvas = useRef<HTMLCanvasElement>(null)
  const borderCanvas = useRef<HTMLCanvasElement>(null)
  const selectCanvas = useRef<HTMLCanvasElement>(null)
  const progressCanvas = useRef<HTMLCanvasElement>(null)
  const progress = useProgress(chId)
  const hoverCanvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 0.5 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const [broken, setBroken] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)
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

  // The canvases are big, so each redraw clears only what the last one drew.
  const spawnDrawn = useRef(new Dirty())
  const hoverDrawn = useRef(new Dirty())

  useEffect(() => {
    const ctx = spawnCanvas.current?.getContext('2d')
    if (!ctx) return
    spawnDrawn.current.clear(ctx)
    for (const [x, y, sz, n] of squares) {
      if (sz !== z) continue
      ctx.fillStyle = `rgba(255, 64, 64, ${Math.min(0.95, 0.4 + n * 0.1)})`
      ctx.fillRect(x - BOUNDS.xMin, y - BOUNDS.yMin, cell, cell)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
      ctx.lineWidth = 1.5
      ctx.strokeRect(x - BOUNDS.xMin, y - BOUNDS.yMin, cell, cell)
      spawnDrawn.current.add(x - BOUNDS.xMin - 1, y - BOUNDS.yMin - 1, cell + 2, 1)
      spawnDrawn.current.add(x - BOUNDS.xMin - 1, y - BOUNDS.yMin + cell + 1, cell + 2, 1)
    }
  }, [squares, z, cell])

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

  // With a character: each subarea tinted by the charm points it still holds for them.
  useEffect(() => {
    const ctx = progressCanvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    if (!grid || !file || !progress) return
    const points = subareaPoints(file, progress)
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
  }, [grid, file, progress])

  // The selection (everything else dimmed, a gold border) and the hovered subarea, on their own
  // canvases so moving the mouse doesn't redraw the selection.
  useEffect(() => {
    const ctx = selectCanvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    const sel = areas && grid && selected ? areas.subareas.find((x) => x.id === selected) : null
    if (!sel || !grid || !areas) return
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
    ctx.fillRect(0, 0, BOUNDS.width, BOUNDS.height)
    forEachRun(sel, (x, y, len) => ctx.clearRect(x - BOUNDS.xMin, y - BOUNDS.yMin, len, 1))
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
    if ((e.target as HTMLElement).closest('button')) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    press.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : null
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const prev = pointers.current.get(e.pointerId)
    setHover(tileAt(e.clientX, e.clientY))
    if (!prev) return
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > CLICK_SLOP) press.current.moved = true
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
    const look = wasPress && e.type === 'pointerup' ? (e.target as HTMLElement).closest<HTMLElement>('[data-creature]') : null
    if (look) onPickCreature(look.dataset.creature!)
    else if (wasPress && e.type === 'pointerup' && areas && grid) {
      const tile = tileAt(e.clientX, e.clientY)
      const id = subareaAt(grid, tile.x, tile.y)
      onSelect(id === selected ? 0 : id)
    }
    press.current = null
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

  return (
    <div
      ref={box}
      className="map-view"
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
        <canvas ref={progressCanvas} width={BOUNDS.width} height={BOUNDS.height} hidden={!areas || !progress} />
        <canvas ref={borderCanvas} width={BOUNDS.width} height={BOUNDS.height} hidden={!areas} />
        <canvas ref={selectCanvas} width={BOUNDS.width} height={BOUNDS.height} />
        <canvas ref={hoverCanvas} width={BOUNDS.width} height={BOUNDS.height} />
        <canvas ref={spawnCanvas} width={BOUNDS.width} height={BOUNDS.height} />
      </div>
      <div className="map-marks" aria-hidden="true">
        <div className="map-marks-layer" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          {areas && <Labels {...near} big={view.s < SUBAREA_LABELS_AT} selected={selected} />}
          {showLooks && view.s >= LOOKS_AT && <SpawnLooks {...near} z={z} active={active} chId={chId} />}
          {file && <Npcs {...near} z={z} all={showNpcs && view.s >= NPCS_AT} picked={npc} world={world} />}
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
 * news); with their look, else a dot. The other towns Yasir may be in are marked as maybes. */
const Npcs = memo(function Npcs({ z, all, picked, world, ...n }: Near & { z: number; all: boolean; picked: number | null; world: string }) {
  const t = useT()
  const npcs = useMapNpcs(world) ?? []
  const pickedName = picked != null ? npcs[picked]?.name : undefined
  return (
    <>
      {npcs.map((p, i) => {
        if (p.z !== z || !(all || i === picked || p.traveler || p.name === pickedName) || !inNear(n, p.x, p.y)) return null
        const cls = `${i === picked || (p.traveler && p.name === pickedName) ? ' on' : ''}${p.traveler ? ' traveler' : ''}${p.maybe && p.maybe > 1 ? ' maybe' : ''}`
        const title = p.traveler ? `${p.name} · ${travelerNote(t, p)}` : p.name
        return p.look ? (
          <span key={i} className={`map-npc-look${cls}`} style={spot(n, p.x, p.y)} title={title}>
            <NpcLook look={p.look} name={p.name} />
            {p.traveler && <span className="map-npc-name">{p.maybe && p.maybe > 1 ? `${p.name}?` : p.name}</span>}
          </span>
        ) : (
          <span key={i} className={`map-npc${cls}`} style={spot(n, p.x, p.y)} title={title} />
        )
      })}
    </>
  )
})

type Cell = { x: number; y: number; list: [string, number][] }
const cellsByFloor = new WeakMap<SpawnsFile, Map<number, Map<string, Cell[]>>>()
/** Floor `z`'s spawn squares, each with its creatures (most spawns first), bucketed by MARK_CHUNK. */
function cellsOf(spawns: SpawnsFile, z: number): Map<string, Cell[]> {
  let floors = cellsByFloor.get(spawns)
  if (!floors) cellsByFloor.set(spawns, (floors = new Map()))
  let chunks = floors.get(z)
  if (!chunks) {
    const at = new Map<string, Cell>()
    for (const [key, squares] of Object.entries(spawns.spawns))
      for (const [x, y, sz, n] of squares) {
        if (sz !== z) continue
        const k = `${x},${y}`
        const c = at.get(k) ?? { x, y, list: [] }
        c.list.push([key, n])
        at.set(k, c)
      }
    chunks = new Map()
    for (const c of at.values()) {
      c.list.sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
      const k = `${Math.floor(c.x / MARK_CHUNK)},${Math.floor(c.y / MARK_CHUNK)}`
      chunks.get(k)?.push(c) ?? chunks.set(k, [c])
    }
    floors.set(z, chunks)
  }
  return chunks
}

/** Each spawn square near the view with the look of its most common creature (the searched one
 * first), "+N" for the others; hovering names them all, clicking picks the shown one. */
const SpawnLooks = memo(function SpawnLooks({ z, active, chId, ...n }: Near & { z: number; active: string; chId: string }) {
  const { spawns } = useSpawns()
  const { catalog } = useCatalogState()
  const progress = useProgress(chId)
  const done = (k: string) => progress?.of(k).status === 'done'
  if (!spawns || !catalog) return null
  const chunks = cellsOf(spawns, z)
  const near: Cell[] = []
  for (let cx = n.x0 / MARK_CHUNK; cx < n.x1 / MARK_CHUNK; cx++)
    for (let cy = n.y0 / MARK_CHUNK; cy < n.y1 / MARK_CHUNK; cy++) near.push(...(chunks.get(`${cx},${cy}`) ?? []))
  if (near.length > MAX_LOOK_CELLS) return null
  const px = spawns.cell * n.s
  const nameOf = (k: string) => catalog.index.bestiary.get(k)?.name ?? catalog.index.bosstiary.get(k)?.name ?? k
  return (
    <>
      {near.map((c) => {
        // The searched creature, else (with a character) one it hasn't finished, else the most common.
        const [shown] = c.list.find(([k]) => k === active) ?? (progress && c.list.find(([k]) => !done(k))) ?? c.list[0]!
        const metric = catalog.index.bestiary.has(shown) ? 'bestiary' : 'bosstiary'
        const entry = catalog.index[metric].get(shown)
        if (!entry) return null
        return (
          <span
            key={`${c.x},${c.y}`}
            className={`map-look${shown === active ? ' on' : ''}${done(shown) ? ' done' : ''}`}
            data-creature={shown}
            style={{ left: (c.x - BOUNDS.xMin) * n.s, top: (c.y - BOUNDS.yMin) * n.s, width: px, height: px }}
            title={c.list.map(([k, m]) => `${nameOf(k)} ×${m}${done(k) ? ' ✓' : ''}`).join('\n')}
          >
            <CellArt metric={metric} entry={entry} still />
            {c.list.length > 1 && <span className="map-look-more">+{c.list.length - 1}</span>}
          </span>
        )
      })}
    </>
  )
})

// The sprites keep their props while the map pans, so only their wrappers move.
const CellArt = memo(CreatureArt)
const NpcLook = memo(function NpcLook({ look, name }: { look: number[]; name: string }) {
  const value = useMemo(() => creatureLook(look), [look])
  return <LookSprite look={value} still fallback={null} alt={name} />
})
