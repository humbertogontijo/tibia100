/** What items.xml says about moving around: floor changes, ladders, teleports and doors by item id. */

export const DOWN = 1
export const NORTH = 2
export const SOUTH = 4
export const EAST = 8
export const WEST = 16
export const SOUTH_ALT = 32
export const EAST_ALT = 64

const FLOOR_CHANGE: Record<string, number> = { down: DOWN, north: NORTH, south: SOUTH, east: EAST, west: WEST, southalt: SOUTH_ALT, eastalt: EAST_ALT }

export type ItemInfo = { floorChange: Map<number, number>; types: Map<number, string> }

export function parseItems(xml: string): ItemInfo {
  const floorChange = new Map<number, number>()
  const types = new Map<number, string>()
  for (const m of xml.matchAll(/<item\s([^>]*?)(\/>|>([\s\S]*?)<\/item>)/g)) {
    const head = m[1]!
    const body = m[3] ?? ''
    const id = head.match(/\bid="(\d+)"/)?.[1]
    const from = head.match(/\bfromid="(\d+)"/)?.[1]
    const to = head.match(/\btoid="(\d+)"/)?.[1]
    const ids: number[] = id ? [Number(id)] : from && to ? Array.from({ length: Number(to) - Number(from) + 1 }, (_, k) => Number(from) + k) : []
    let fc = 0
    for (const a of body.matchAll(/key="floorchange"\s+value="([a-z]+)"/gi)) fc |= FLOOR_CHANGE[a[1]!.toLowerCase()] ?? 0
    const type = body.match(/key="type"\s+value="([a-z]+)"/i)?.[1]?.toLowerCase()
    for (const i of ids) {
      if (fc) floorChange.set(i, (floorChange.get(i) ?? 0) | fc)
      if (type) types.set(i, type)
    }
  }
  return { floorChange, types }
}
