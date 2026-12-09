/**
 * Moves Crystal Server's Lua scripts make, read with patterns (not run): quest levers, scripted
 * teleports and NPC travel. Heuristic by nature; the evaluation decides whether to trust them.
 */
import type { Pos } from './links'

const POSITION = /Position\(\s*(\d{5})\s*,\s*(\d{5})\s*,\s*(\d{1,2})\s*\)|\{\s*x\s*=\s*(\d{5})\s*,\s*y\s*=\s*(\d{5})\s*,\s*z\s*=\s*(\d{1,2})\s*\}/g

export function positions(text: string): Pos[] {
  return [...text.matchAll(POSITION)].map((m) => (m[1] ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Number(m[4]), Number(m[5]), Number(m[6])]))
}

export type Script = {
  /** Action / unique ids the script registers (`:aid(…)`, `:uid(…)`). */
  ids: number[]
  /** `[id] = { … Position(…) … }` entries on one line: id → the positions there. */
  keyed: Map<number, Pos[]>
  /** Every position in the file. */
  all: Pos[]
  /** Moves a player somewhere (`teleportTo`). */
  teleports: boolean
}

export function readScript(lua: string): Script {
  const ids: number[] = []
  for (const m of lua.matchAll(/:(?:aid|uid)\(([\d\s,]+)\)/g)) for (const n of m[1]!.split(',')) if (n.trim()) ids.push(Number(n))
  const keyed = new Map<number, Pos[]>()
  for (const line of lua.split('\n')) {
    const m = line.match(/^\s*\[(\d{3,5})\]\s*=/)
    if (!m) continue
    const ps = positions(line)
    if (ps.length) keyed.set(Number(m[1]), ps)
  }
  return { ids, keyed, all: positions(lua), teleports: /teleportTo\s*\(/.test(lua) }
}

/** An NPC script's name and the places it travels to (lines mentioning travel, with a position). */
export function readTravel(lua: string): { name: string; to: Pos[] } | null {
  const name = lua.match(/internalNpcName\s*=\s*"([^"]+)"/)?.[1]
  if (!name) return null
  const to: Pos[] = []
  for (const line of lua.split('\n')) {
    if (/^\s*--/.test(line) || !/travel/i.test(line)) continue
    to.push(...positions(line))
  }
  return to.length ? { name, to } : null
}

/**
 * A startup table (`data-global/startup/tables/*.lua`): Canary servers set action / unique ids at
 * startup, by position, instead of in the map. `[id] = { itemId = …, itemPos = { {x, y, z}, … } }`
 * → id → the item positions.
 */
export function readStartupTable(lua: string): Map<number, Pos[]> {
  const out = new Map<number, Pos[]>()
  let id = 0
  for (const line of lua.split('\n')) {
    const code = line.replace(/--.*$/, '')
    const m = code.match(/^\s*\[(\d+)\]\s*=\s*\{/)
    if (m) id = Number(m[1])
    if (!id) continue
    const ps = positions(code)
    if (ps.length) out.set(id, [...(out.get(id) ?? []), ...ps])
  }
  return out
}
