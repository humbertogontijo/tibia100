/**
 * What players read in the game about a world today (Guide NPC answers, the World Board), kept on
 * this device until the next server save. Nothing goes to a server: a player shares a reading as
 * a link (`/today/import?ws=`, see `encodeShare`); its screen adds what the player picks here. A link also carries the world's
 * Dream Scar turn when the player set one (`dreamScar.ts`). Only what players read or set goes in a
 * link: never what Observer reports.
 */
import { useSyncExternalStore } from 'react'
import { decodeShare, encodeShare, mergeStatus, type WorldStatus } from '@tibia100/shared/worldStatus'
import { setDreamScarOffset } from './dreamScar'
import { lastServerSaveMs } from '../lib/monsterChecks'
import { appUrl } from '../lib/paths'

const KEY = 'ttf.worldStatus.v1'
/** The query parameter a share link carries its day in. */
export const SHARE_PARAM = 'ws'

type Stored = Record<string, WorldStatus>
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

let cache: { raw: string | null; value: Stored } | null = null
function read(): Stored {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    // Storage blocked: keep what this page read in memory.
    return cache?.value ?? {}
  }
  if (cache && cache.raw === raw) return cache.value
  let value: Stored = {}
  try {
    value = raw ? (JSON.parse(raw) as Stored) : {}
  } catch {
    value = {}
  }
  cache = { raw, value }
  return value
}
function write(value: Stored) {
  const raw = JSON.stringify(value)
  try {
    localStorage.setItem(KEY, raw)
    cache = { raw, value }
  } catch {
    // Kept in memory for this page: tie it to what storage still holds, so `read` keeps it.
    let stored: string | null = null
    try {
      stored = localStorage.getItem(KEY)
    } catch {
      /* blocked: `read` returns the cache */
    }
    cache = { raw: stored, value }
  }
  listeners.forEach((fn) => fn())
}

/** Only what was read since the last server save. */
function current(status: WorldStatus | undefined, now = Date.now()): WorldStatus | null {
  if (!status) return null
  const since = lastServerSaveMs(now)
  const fresh = (at: string) => Date.parse(at) >= since
  const guide = Object.fromEntries(Object.entries(status.guide).filter(([, g]) => fresh(g.at)))
  const board = status.board && fresh(status.board.at) ? status.board : null
  return Object.keys(guide).length || board ? { ...status, guide, board } : null
}

const keyOf = (world: string) => world.trim().toLowerCase()

/** Merges a reading into its world's day (and forgets the days before server save). */
export function saveWorldStatus(status: WorldStatus): void {
  const all = read()
  const next: Stored = {}
  for (const [k, v] of Object.entries(all)) {
    const c = current(v)
    if (c) next[k] = c
  }
  const k = keyOf(status.world)
  next[k] = next[k] ? mergeStatus(next[k], status) : { ...status, world: status.world.trim() }
  write(next)
}

/** Forgets today's guide answers (`'guide'`) or World Board reading (`'board'`) for `world` on this device. */
export function clearWorldStatus(world: string, part: 'guide' | 'board'): void {
  const all = { ...read() }
  const k = keyOf(world)
  const day = all[k]
  if (!day) return
  const next = part === 'guide' ? { ...day, guide: {} } : { ...day, board: null }
  if (Object.keys(next.guide).length || next.board) all[k] = next
  else delete all[k]
  write(all)
}

/** The world's day as read on this device (or shared to it); null when nobody read it today. */
export function useWorldStatus(world: string): WorldStatus | null {
  const stored = useSyncExternalStore(subscribe, read)
  return world ? current(stored[keyOf(world)]) : null
}

/** The import screen a share link opens (`?ws=`). */
const SHARE_PATH = 'today/import'

/**
 * A link that adds `world`'s day (`status`, as read so far today) and its Dream Scar turn (when the
 * player set one) to whoever opens it; null when there's nothing to share.
 */
export function shareLink(world: string, status: WorldStatus | null, dreamScar?: number): string | null {
  const day = current(status ?? undefined) ?? { world: world.trim(), guide: {}, board: null }
  const value = encodeShare(day, { dreamScar })
  return value ? appUrl(`${SHARE_PATH}?${SHARE_PARAM}=${encodeURIComponent(value)}`) : null
}

/** What a share link carries: its world, the day's readings still current, and the Dream Scar turn. */
type SharedToday = { world: string; day: WorldStatus | null; dreamScar?: number }

/** A share link's contents, to preview (nothing is saved); null when it can't be read or brings nothing current. */
export function readShare(value: string): SharedToday | null {
  const shared = decodeShare(value)
  if (!shared) return null
  const { dreamScar, ...readings } = shared
  const day = current(readings)
  if (!day && dreamScar == null) return null
  return { world: shared.world, day, dreamScar }
}

/** What of a share link to add: the guide answers (by world change), the board reading, the Dream Scar turn. */
type SharePick = { guide: string[]; board: boolean; dreamScar: boolean }

/** Adds the picked parts of a share link to this device. */
export function applyShare(shared: SharedToday, pick: SharePick): void {
  const { day } = shared
  if (day) {
    const guide = Object.fromEntries(Object.entries(day.guide).filter(([change]) => pick.guide.includes(change)))
    const board = pick.board ? day.board : null
    if (Object.keys(guide).length || board) saveWorldStatus({ world: day.world, guide, board })
  }
  if (pick.dreamScar && shared.dreamScar != null) setDreamScarOffset(shared.world, shared.dreamScar)
}
