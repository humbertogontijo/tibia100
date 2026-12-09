/**
 * A streaming reader for OTBM (Open Tibia's binary map): every tile with its items.
 *
 * Nodes open with 0xFE and a type byte and close with 0xFF; 0xFD escapes the next byte. A tile area
 * (type 4) holds tiles (5, or 14 for a house tile) at offsets from its base; a tile's properties may
 * hold one item inline (attribute 9), and its item nodes (6) follow, each an item id and attributes.
 * Items inside containers are skipped: only what lies on the tile matters for moving around.
 */

const START = 0xfe
const END = 0xff
const ESC = 0xfd
const TILE_AREA = 4
const TILE = 5
const HOUSE_TILE = 14
const ITEM = 6

export type MapItem = { id: number; aid?: number; uid?: number; dest?: [number, number, number] }
export type MapTile = { x: number; y: number; z: number; house: boolean; items: MapItem[] }

/** Bytes of each item attribute; null: a string (u16 length first). Unknown ends the item's read. */
const ATTR_SIZE: Record<number, number | null> = {
  1: null, // description
  3: 4, // tile flags
  4: 2, // action id
  5: 2, // unique id
  6: null, // text
  7: null, // description
  8: 5, // teleport destination: x u16, y u16, z u8
  9: 2, // item
  10: 2, // depot id
  12: 1, // rune charges
  14: 1, // house door id
  15: 1, // count
  16: 4, // duration
  17: 1, // decaying state
  18: 4, // written date
  19: null, // written by
  20: 4, // sleeper guid
  21: 4, // sleep start
  22: 2, // charges
}

/** An item's attributes (after its id at `k`). */
function readItem(p: number[], k: number): MapItem {
  const u16 = (j: number) => p[j]! | (p[j + 1]! << 8)
  const item: MapItem = { id: u16(k) }
  k += 2
  while (k < p.length) {
    const attr = p[k++]!
    const size = ATTR_SIZE[attr]
    if (size === undefined) break
    if (attr === 4) item.aid = u16(k)
    else if (attr === 5) item.uid = u16(k)
    else if (attr === 8) item.dest = [u16(k), u16(k + 2), p[k + 4]!]
    k += size === null ? 2 + u16(k) : size
  }
  return item
}

/** Calls `onTile` for every tile, once its items are read. `buf` is the unzipped file. */
export function readTiles(buf: Uint8Array, onTile: (t: MapTile) => void): void {
  let i = 4 // "OTBM" or 0
  const types: number[] = []
  let ax = 0
  let ay = 0
  let az = 0
  let tile: MapTile | null = null
  const props = (): number[] => {
    const out: number[] = []
    while (i < buf.length) {
      const b = buf[i]!
      if (b === START || b === END) break
      if (b === ESC) i++
      out.push(buf[i++]!)
    }
    return out
  }
  while (i < buf.length) {
    const b = buf[i++]!
    if (b === START) {
      const type = buf[i++]!
      const p = props()
      const parent = types[types.length - 1]
      types.push(type)
      if (type === TILE_AREA) (ax = p[0]! | (p[1]! << 8)), (ay = p[2]! | (p[3]! << 8)), (az = p[4]!)
      else if (type === TILE || type === HOUSE_TILE) {
        tile = { x: ax + p[0]!, y: ay + p[1]!, z: az, house: type === HOUSE_TILE, items: [] }
        let k = type === HOUSE_TILE ? 6 : 2
        while (k < p.length) {
          const attr = p[k++]!
          if (attr === 3) k += 4
          else if (attr === 9) (tile.items.push({ id: p[k]! | (p[k + 1]! << 8) }), (k += 2))
          else break
        }
      } else if (type === ITEM && tile && (parent === TILE || parent === HOUSE_TILE)) tile.items.push(readItem(p, 0))
    } else if (b === END) {
      const type = types.pop()
      if ((type === TILE || type === HOUSE_TILE) && tile) (onTile(tile), (tile = null))
      props()
    }
  }
}
