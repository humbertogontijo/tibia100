/**
 * The Cyclopedia map's areas, subareas and NPCs (`areas.json`: the client's `map.dat`; see the data
 * pipeline's `site/write.ts`), and the lookups the map draws with. Loaded by the map only.
 *
 * Subareas have shapes on the surface only; the map uses them on floors 0 to `subareaFloor` (7).
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'

import type { AreasFile, MapArea, MapNpc, MapSubarea, MapTile, MapTraveler, SubareaBasis } from '@tibia100/shared/siteData'

export type { AreasFile, MapArea, MapNpc, MapSubarea, MapTile, MapTraveler, SubareaBasis }

let pending: Promise<AreasFile> | null = null

export function loadAreas(): Promise<AreasFile> {
  pending ??= fetch(assetUrl('data/areas.json'), { cache: 'no-cache' }).then((res) => {
    if (!res.ok) throw new Error(`areas.json: HTTP ${res.status}`)
    return res.json() as Promise<AreasFile>
  })
  pending.catch(() => {
    pending = null
  })
  return pending
}

export function useAreas(): AreasFile | null {
  const [areas, setAreas] = useState<AreasFile | null>(null)
  useEffect(() => {
    let live = true
    loadAreas().then(
      (a) => live && setAreas(a),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  return areas
}

/** Which subarea covers each surface tile, and each shaped subarea's border tiles. */
export type SubareaGrid = {
  x: number
  y: number
  width: number
  height: number
  /** Subarea id per tile, row by row from (x, y); 0 for none. */
  ids: Uint16Array
}

/** Calls `fn(x, y, length)` for each run of a subarea's tiles. */
export function forEachRun(s: MapSubarea, fn: (x: number, y: number, len: number) => void): void {
  if (!s.origin) return
  const [ox, oy] = s.origin
  for (let i = 0; i < s.runs.length; i += 3) fn(ox + s.runs[i + 1]!, oy + s.runs[i]!, s.runs[i + 2]!)
}

export function subareaGrid(subareas: MapSubarea[]): SubareaGrid {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const s of subareas)
    forEachRun(s, (x, y, len) => {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x + len - 1)
      y1 = Math.max(y1, y)
    })
  if (x0 > x1) return { x: 0, y: 0, width: 0, height: 0, ids: new Uint16Array(0) }
  const width = x1 - x0 + 1
  const height = y1 - y0 + 1
  const ids = new Uint16Array(width * height)
  for (const s of subareas) forEachRun(s, (x, y, len) => ids.fill(s.id, (y - y0) * width + x - x0, (y - y0) * width + x - x0 + len))
  return { x: x0, y: y0, width, height, ids }
}

/** The subarea on surface tile (x, y); 0 for none. */
export function subareaAt(g: SubareaGrid, x: number, y: number): number {
  const cx = x - g.x
  const cy = y - g.y
  return cx >= 0 && cy >= 0 && cx < g.width && cy < g.height ? g.ids[cy * g.width + cx]! : 0
}

/** Calls `fn(x, y)` for each tile of `id` (every subarea when `id` is null) next to a tile of another. */
export function forEachBorderTile(g: SubareaGrid, id: number | null, fn: (x: number, y: number, id: number) => void, subareas?: MapSubarea[]): void {
  const { ids, width: w, height: h } = g
  // A tile on the grid's edge borders the outside; inside, compare with the four neighbours.
  const check = (i: number, cx: number, cy: number) => {
    const v = ids[i]!
    if (cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1 || ids[i - 1] !== v || ids[i + 1] !== v || ids[i - w] !== v || ids[i + w] !== v)
      fn(cx + g.x, cy + g.y, v)
  }
  if (id === null) {
    for (let cy = 0, i = 0; cy < h; cy++)
      for (let cx = 0; cx < w; cx++, i++) if (ids[i] !== 0) check(i, cx, cy)
    return
  }
  const s = subareas?.find((x) => x.id === id)
  if (s)
    forEachRun(s, (x, y, len) => {
      const cy = y - g.y
      for (let cx = x - g.x; cx < x - g.x + len; cx++) check(cy * w + cx, cx, cy)
    })
}

const grids = new WeakMap<AreasFile, SubareaGrid>()
/** `subareaGrid` of the file's subareas, built once per file. */
export function gridOf(areas: AreasFile): SubareaGrid {
  let g = grids.get(areas)
  if (!g) grids.set(areas, (g = subareaGrid(areas.subareas)))
  return g
}

/** A box of tiles, [x0, x1) × [y0, y1). */
export type TileBox = { x0: number; y0: number; x1: number; y1: number }

export const inBox = (b: TileBox, x: number, y: number): boolean => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1

type Lookups = { byId: Map<number, MapSubarea>; areaName: Map<number, string>; anchor: Map<number, MapTile> }
const lookups = new WeakMap<AreasFile, Lookups>()
function lookupsOf(areas: AreasFile): Lookups {
  let l = lookups.get(areas)
  if (!l) {
    const anchor = new Map<number, MapTile>()
    for (const [, x, y, z, sub] of areas.npcs) if (!anchor.has(sub)) anchor.set(sub, [x, y, z])
    for (const s of areas.subareas) {
      const at = labelOf(s)
      if (at) anchor.set(s.id, at)
    }
    l = { byId: new Map(areas.subareas.map((s) => [s.id, s])), areaName: new Map(areas.areas.map((a) => [a.id, a.name])), anchor }
    lookups.set(areas, l)
  }
  return l
}

/** A subarea by id (built once per file). */
export const subareaById = (areas: AreasFile, id: number): MapSubarea | undefined => lookupsOf(areas).byId.get(id)

/** The name of the area listing a subarea ('' when unknown). */
export const areaNameOf = (areas: AreasFile, areaId: number): string => lookupsOf(areas).areaName.get(areaId) ?? ''

/** Where a subarea is: its label (`labelOf`), else where its first NPC stands (subareas with no
 * shape, mostly underground); null when neither. */
export const anchorOf = (areas: AreasFile, id: number): MapTile | null => lookupsOf(areas).anchor.get(id) ?? null

/** Tiles a subarea covers. */
export function tilesOf(s: MapSubarea): number {
  let n = 0
  for (let i = 2; i < s.runs.length; i += 3) n += s.runs[i]!
  return n
}

/** Below this many tiles, a subarea without map.dat's label is a leftover patch (a few tiles of
 * "Venore" around the city's subareas): the map neither names nor offers it. */
const MIN_UNLABELED_TILES = 500

/** The subarea is a place to name and offer: it has a shape and map.dat labels it or it is large. */
export function isPlace(s: MapSubarea): boolean {
  return !!s.origin && s.runs.length > 0 && (!!s.label || tilesOf(s) >= MIN_UNLABELED_TILES)
}

/**
 * A place by name: a subarea (also "<name> City", as TibiaWiki says "Port Hope" for the map's "Port
 * Hope City"), else an area. Names joined with " · " (a raid's "area · subarea") are tried from the
 * last. Null when nothing matches.
 */
export function findPlace(areas: AreasFile, name: string): { subarea: MapSubarea | null; at: MapTile } | null {
  for (const part of name.split(' · ').reverse()) {
    const n = part.trim().toLowerCase()
    if (!n) continue
    for (const candidate of [n, `${n} city`]) {
      const sub = areas.subareas.find((s) => isPlace(s) && s.name.toLowerCase() === candidate)
      const at = sub && labelOf(sub)
      if (sub && at) return { subarea: sub, at }
    }
    const area = areas.areas.find((a) => a.name.toLowerCase() === n)
    if (area?.label) return { subarea: null, at: area.label }
  }
  return null
}

/** Where to write a subarea's name: map.dat's label, else the middle run of its middle row. */
export function labelOf(s: MapSubarea): MapTile | null {
  if (s.label) return s.label
  if (!s.origin || !s.runs.length) return null
  const rows = s.runs.length / 3
  const i = Math.floor(rows / 2) * 3
  return [s.origin[0] + s.runs[i + 1]! + Math.floor(s.runs[i + 2]! / 2), s.origin[1] + s.runs[i]!, s.origin[2]]
}
