/**
 * TibiaMaps' map data (github.com/tibiamaps/tibia-map-data, MIT): one image per floor, 1 px per
 * tile, served from GitHub Pages (any origin may load them). The site shows them; the scrapers
 * download them into `data/tibiamaps/`.
 */

export const TIBIAMAPS_MAP_DATA = 'https://tibiamaps.github.io/tibia-map-data'

/** `bounds.json`: the floor images' top-left tile, their size, and the floors there are ("00".."15"). */
export type MapBounds = { xMin: number; yMin: number; width: number; height: number; floorIDs: string[] }

/** The bounds as of the last check, for the site to place images without reading `bounds.json`. */
export const MAP_BOUNDS: Omit<MapBounds, 'floorIDs'> = { xMin: 31744, yMin: 30976, width: 2560, height: 2048 }

/** A floor's id in the file names: 0 → "00". */
export const floorId = (z: number) => String(z).padStart(2, '0')

/** One floor's image: `map` (what the minimap shows) or `path` (how walkable each tile is). */
export const floorImageUrl = (floor: number | string, kind: 'map' | 'path') =>
  `${TIBIAMAPS_MAP_DATA}/floor-${typeof floor === 'number' ? floorId(floor) : floor}-${kind}.png`

export type Fetcher = (url: string) => Promise<Response>

export async function fetchBounds(get: Fetcher = (url) => fetch(url)): Promise<MapBounds> {
  const res = await get(`${TIBIAMAPS_MAP_DATA}/bounds.json`)
  if (!res.ok) throw new Error(`bounds.json: HTTP ${res.status}`)
  return (await res.json()) as MapBounds
}
