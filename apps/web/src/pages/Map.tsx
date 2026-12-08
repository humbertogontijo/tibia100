/**
 * The world map with where a creature spawns. Floor images come from TibiaMaps
 * (github.com/tibiamaps/tibia-map-data, MIT, made for hotlinking); spawns from `spawns.json`.
 * `?c=<creature key>` picks the creature, `?z=<floor>` the floor.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCatalogState } from '../data/CatalogProvider'
import { busiestSquare, floorsOf, useSpawns, type SpawnSquare } from '../data/spawns'
import { fmt, useT } from '../i18n'

const TILES = 'https://tibiamaps.github.io/tibia-map-data'
/** TibiaMaps' `bounds.json`: the floor images' top-left tile and size (1 px per tile). */
const BOUNDS = { xMin: 31744, yMin: 30976, width: 2560, height: 2048 }
const GROUND = 7
const MIN_SCALE = 0.2
const MAX_SCALE = 8
const floorName = (z: number) => String(z).padStart(2, '0')

type View = { x: number; y: number; s: number }

export function MapPage() {
  const t = useT()
  const { catalog } = useCatalogState()
  const { spawns, failed } = useSpawns()
  const [params, setParams] = useSearchParams()
  const key = params.get('c') ?? ''
  const zParam = Number(params.get('z'))
  const z = Number.isInteger(zParam) && params.has('z') && zParam >= 0 && zParam <= 15 ? zParam : GROUND
  const [query, setQuery] = useState('')

  const creatures = useMemo(() => {
    if (!catalog || !spawns) return []
    return [...catalog.bestiary, ...catalog.bosstiary]
      .filter((e) => spawns.spawns[e.key])
      .map((e) => ({ key: e.key, name: e.name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [catalog, spawns])
  const nameOf = (k: string) => creatures.find((c) => c.key === k)?.name ?? catalog?.index.bestiary.get(k)?.name ?? catalog?.index.bosstiary.get(k)?.name
  const squares: SpawnSquare[] = (key && spawns?.spawns[key]) || []
  const floors = useMemo(() => floorsOf(squares), [squares])

  useEffect(() => setQuery(key ? (nameOf(key) ?? '') : ''), [key, creatures.length])

  // A link with just `?c=` opens on the floor where the creature spawns most.
  useEffect(() => {
    if (key && spawns && !params.has('z') && floors[0] && floors[0].z !== GROUND) update({ z: floors[0].z })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, spawns])

  const update = (next: { c?: string; z?: number }) => {
    const p = new URLSearchParams(params)
    if (next.c !== undefined) next.c ? p.set('c', next.c) : p.delete('c')
    if (next.z !== undefined) next.z === GROUND ? p.delete('z') : p.set('z', String(next.z))
    setParams(p, { replace: true })
  }

  const pick = (name: string) => {
    setQuery(name)
    const hit = creatures.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())
    if (!hit || !spawns) return
    const top = floorsOf(spawns.spawns[hit.key]!)[0]
    update({ c: hit.key, z: top?.z ?? GROUND })
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('map.title')}</h1>
          <p>{t('map.sub')}</p>
        </div>
      </div>
      <div className="map-controls">
        <input
          className="input"
          type="search"
          list="map-creatures"
          value={query}
          onChange={(e) => pick(e.target.value)}
          placeholder={spawns ? t('map.search') : t('common.loading')}
          aria-label={t('map.search')}
          disabled={!spawns}
        />
        <datalist id="map-creatures">
          {creatures.map((c) => (
            <option key={c.key} value={c.name} />
          ))}
        </datalist>
        {key && (
          <button className="btn" onClick={() => update({ c: '' })}>
            {t('map.clear')}
          </button>
        )}
        <label className="map-floor">
          {t('map.floor')}
          <select className="input" value={z} onChange={(e) => update({ z: Number(e.target.value) })}>
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i} value={i}>
                {i === GROUND ? t('map.ground', { z: i }) : i < GROUND ? t('map.above', { z: i, n: GROUND - i }) : t('map.below', { z: i, n: i - GROUND })}
              </option>
            ))}
          </select>
        </label>
      </div>
      {failed && <p className="muted">{t('map.failed')}</p>}
      {key && spawns && (
        <p className="muted small map-floors">
          {floors.length === 0
            ? t('map.noSpawns')
            : <>
                {t('map.spawnsOn')}{' '}
                {floors.map((f) => (
                  <button key={f.z} className="chip" aria-pressed={f.z === z} onClick={() => update({ z: f.z })}>
                    {t('map.floorCount', { z: f.z, n: fmt(f.n) })}
                  </button>
                ))}
              </>}
        </p>
      )}
      <MapView z={z} squares={squares} cell={spawns?.cell ?? 16} focusKey={`${key}:${z}:${squares.length}`} />
      <p className="muted small">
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

function MapView({ z, squares, cell, focusKey }: { z: number; squares: SpawnSquare[]; cell: number; focusKey: string }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 0.5 })
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const [broken, setBroken] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const viewRef = useRef(view)
  viewRef.current = view

  // Center on Thais at first, then on the creature's busiest spot whenever creature or floor changes.
  const centerOn = (tx: number, ty: number, s: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    setView({ s, x: r.width / 2 - (tx - BOUNDS.xMin) * s, y: r.height / 2 - (ty - BOUNDS.yMin) * s })
  }
  useEffect(() => {
    const spot = busiestSquare(squares, z, cell)
    if (spot) centerOn(spot[0] + cell / 2, spot[1] + cell / 2, 2)
    else if (!squares.length) centerOn(32369, 32241, 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey])

  useEffect(() => setBroken(false), [z])

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, BOUNDS.width, BOUNDS.height)
    for (const [x, y, sz, n] of squares) {
      if (sz !== z) continue
      ctx.fillStyle = `rgba(255, 64, 64, ${Math.min(0.95, 0.4 + n * 0.1)})`
      ctx.fillRect(x - BOUNDS.xMin, y - BOUNDS.yMin, cell, cell)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
      ctx.lineWidth = 1.5
      ctx.strokeRect(x - BOUNDS.xMin, y - BOUNDS.yMin, cell, cell)
    }
  }, [squares, z, cell])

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

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const prev = pointers.current.get(e.pointerId)
    const v = viewRef.current
    setHover({ x: Math.floor((e.clientX - r.left - v.x) / v.s) + BOUNDS.xMin, y: Math.floor((e.clientY - r.top - v.y) / v.s) + BOUNDS.yMin })
    if (!prev) return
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
  const onPointerUp = (e: React.PointerEvent) => pointers.current.delete(e.pointerId)

  const zoomButton = (factor: number) => {
    const r = box.current?.getBoundingClientRect()
    if (r) zoomAt(r.width / 2, r.height / 2, factor)
  }

  return (
    <div
      ref={box}
      className="map-view"
      onPointerDown={onPointerDown}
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
        <canvas ref={canvas} width={BOUNDS.width} height={BOUNDS.height} />
      </div>
      <div className="map-zoom">
        <button className="btn" onClick={() => zoomButton(1.5)} aria-label={t('map.zoomIn')}>
          +
        </button>
        <button className="btn" onClick={() => zoomButton(1 / 1.5)} aria-label={t('map.zoomOut')}>
          −
        </button>
      </div>
      {hover && <span className="map-coords">{`${hover.x}, ${hover.y}, ${z}`}</span>}
      {broken && <p className="map-broken">{t('map.imageFailed')}</p>}
    </div>
  )
}
