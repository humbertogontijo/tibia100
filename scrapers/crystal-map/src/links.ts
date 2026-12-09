/**
 * Where a floor change takes you, by the engine's own rules (Crystal Server's
 * `Tile::queryDestination`): a tile with a "down" floor change drops you one floor, shifted by the
 * floor change you land beside; any other floor change lifts you one floor in its direction.
 * Ladders and rope spots lift you one floor and one tile south (`Position:moveUpstairs`).
 */
import { DOWN, EAST, EAST_ALT, NORTH, SOUTH, SOUTH_ALT, WEST } from './items'

export type Pos = [number, number, number]

export const key = (x: number, y: number, z: number) => (z * 65536 + y) * 65536 + x

/** `flags`: each tile's floor-change bits (ORed over its items). */
export function floorChangeDestination(x: number, y: number, z: number, f: number, flags: Map<number, number>): Pos {
  const at = (ax: number, ay: number, az: number) => flags.get(key(ax, ay, az)) ?? 0
  if (f & DOWN) {
    const dz = z + 1
    if (at(x, y - 1, dz) & SOUTH_ALT) return [x, y - 2, dz]
    if (at(x - 1, y, dz) & EAST_ALT) return [x - 2, y, dz]
    const below = at(x, y, dz)
    let dx = x
    let dy = y
    if (below & NORTH) dy++
    if (below & SOUTH) dy--
    if (below & SOUTH_ALT) dy -= 2
    if (below & EAST) dx--
    if (below & EAST_ALT) dx -= 2
    if (below & WEST) dx++
    return [dx, dy, dz]
  }
  let dx = x
  let dy = y
  if (f & NORTH) dy--
  if (f & SOUTH) dy++
  if (f & EAST) dx++
  if (f & WEST) dx--
  if (f & SOUTH_ALT) dy += 2
  if (f & EAST_ALT) dx += 2
  return [dx, dy, z - 1]
}

/** A ladder or rope spot: up a floor, one tile south. */
export const upstairs = (x: number, y: number, z: number): Pos => [x, y + 1, z - 1]
