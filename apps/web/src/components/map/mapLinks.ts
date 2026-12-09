/**
 * The map's state as URL parameters (the Tools page's map keeps it there; links open the map with
 * it), and the character the map and the other tools last showed, remembered per browser.
 */
import { GROUND } from './floors'
import { NO_MAP_STATE, type MapState, type MapTab } from './MapExplorer'

/** What a link asks the map to show: anything left out stays as it opens. */
export type MapTarget = Partial<MapState>

const CHARACTER_KEY = 'tibia100.mapCharacter'
const TABS: MapTab[] = ['bestiary', 'npcs', 'echo', 'exiva']
/** Where the map lives: the Tools page's map tool. */
export const MAP_PATH = '/tools/map'

/** The character last picked ('' for none); null when none was ever picked here. */
export function rememberedCharacterChoice(): string | null {
  try {
    return localStorage.getItem(CHARACTER_KEY)
  } catch {
    return null
  }
}

export function rememberedMapCharacter(): string {
  return rememberedCharacterChoice() ?? ''
}

/** Remembers the pick, '' (no character) included. */
export function rememberMapCharacter(id: string): void {
  try {
    localStorage.setItem(CHARACTER_KEY, id)
  } catch {
    // private mode: the map just won't remember
  }
}

export function mapStateFrom(params: URLSearchParams): MapState {
  const z = Number(params.get('z'))
  const a = Number(params.get('a'))
  return {
    c: params.get('c') ?? '',
    z: params.has('z') && Number.isInteger(z) && z >= 0 && z <= 15 ? z : null,
    a: Number.isInteger(a) && a > 0 ? a : 0,
    n: params.get('n') ?? '',
    p: params.get('p') ?? '',
    ch: params.has('ch') ? (params.get('ch') ?? '') : rememberedMapCharacter(),
    // Anything else (the old Creatures, Hunting spots and Hunting tabs included) is Bestiary.
    tab: TABS.find((x) => x === params.get('tab')) ?? 'bestiary',
  }
}

export function mapStateParams(s: MapTarget): URLSearchParams {
  const p = new URLSearchParams()
  if (s.c) p.set('c', s.c)
  if (s.z != null && s.z !== GROUND) p.set('z', String(s.z))
  if (s.a) p.set('a', String(s.a))
  if (s.n) p.set('n', s.n)
  if (s.p) p.set('p', s.p)
  if (s.ch) p.set('ch', s.ch)
  if (s.tab && s.tab !== ('bestiary' satisfies MapTab)) p.set('tab', s.tab)
  return p
}

/** The map's route for a target. */
export function mapHref(target: MapTarget): string {
  const q = mapStateParams(target).toString()
  return q ? `${MAP_PATH}?${q}` : MAP_PATH
}

/** A target as the map's whole state. */
export function mapStateOf(target: MapTarget): MapState {
  return { ...NO_MAP_STATE, ch: rememberedMapCharacter(), ...target, z: target.z ?? null }
}
