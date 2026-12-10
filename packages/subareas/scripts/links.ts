/**
 * Crystal Server's ways around the map (`@tibia100/data/crystal-server/links`) as growth links: each kind
 * on request, its ends snapped to walkable tiles; and its door tiles made walkable.
 */
import linksFile from '@tibia100/data/crystal-server/links'
import type { Kind, LinksFile } from '@tibia100/crystal-server'
import { WALK, WALL, indexOf, snap, type World } from '../src/grow'

const file = linksFile as unknown as LinksFile

export function jumps(world: World, kinds: Kind[]): Map<number, number[]> {
  const want = new Set(kinds.map((k) => file.kinds.indexOf(k)))
  const out = new Map<number, number[]>()
  const l = file.links
  for (let k = 0; k < l.length; k += 7) {
    if (!want.has(l[k + 6]!)) continue
    const from = snap(world, l[k]!, l[k + 1]!, l[k + 2]!, 1)
    const to = snap(world, l[k + 3]!, l[k + 4]!, l[k + 5]!, 2)
    if (from >= 0 && to >= 0 && from !== to) (out.get(from) ?? out.set(from, []).get(from)!).push(to)
  }
  return out
}

/** Door tiles a minimap drew as walls become walkable. Returns how many changed. */
export function openDoors(world: World): number {
  let n = 0
  const d = file.doors
  for (let k = 0; k < d.length; k += 3) {
    const i = indexOf(world, d[k]!, d[k + 1]!, d[k + 2]!)
    if (i >= 0 && world.tiles[i] === WALL) (world.tiles[i] = WALK), n++
  }
  return n
}

const LINK_KINDS = file.kinds
