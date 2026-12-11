/**
 * What players read from Guide NPCs about a world today, kept on this device until the next
 * server save. It leaves the device only when the player shares it: as a link, or on Nostr when
 * they turned publishing on (both `share/kinds/guide.ts`). A shared link's answers land here
 * (`pages/Share.tsx`).
 */
import { useSyncExternalStore } from 'react'
import { mergeStatus, type WorldStatus } from '@tibia100/shared/worldStatus'
import { lastServerSaveMs } from '../lib/monsterChecks'

const KEY = 'ttf.worldStatus.v1'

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
  const guide = Object.fromEntries(Object.entries(status.guide ?? {}).filter(([, g]) => fresh(g.at)))
  return Object.keys(guide).length ? { world: status.world, guide } : null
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

/** Forgets today's guide answers for `world` on this device. */
export function clearWorldStatus(world: string): void {
  const all = { ...read() }
  delete all[keyOf(world)]
  write(all)
}

/** The world's day as read on this device (or shared to it); null when nobody read it today. */
export function useWorldStatus(world: string): WorldStatus | null {
  const stored = useSyncExternalStore(subscribe, read)
  return world ? current(stored[keyOf(world)]) : null
}
