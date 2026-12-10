/**
 * The Dream Scar turn a player set for a world, when the boss they saw there isn't the one the
 * site worked out (`lib/rotations`): per browser, by world. An unplanned server save moves a
 * world's turn on again, so it stays a correction the player can redo or clear, never a fact.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'tibia100.dreamScar'
const listeners = new Set<() => void>()

function read(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object') return {}
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => Number.isInteger(v) && v >= 0 && v < 5)) as Record<string, number>
  } catch {
    return {}
  }
}

let current = read()

function write(next: Record<string, number>) {
  current = next
  try {
    if (Object.keys(next).length) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    // Not saved; it still applies until the page reloads.
  }
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return
    current = read()
    l()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

/** Every world's offset the player set, by world, and a way to set or clear one (for Account). */
export function useDreamScarOffsets(): [Record<string, number>, (world: string, offset: number | null) => void] {
  const all = useSyncExternalStore(subscribe, () => current, () => current)
  const set = (world: string, offset: number | null) => {
    const next = { ...current }
    if (offset == null) delete next[world]
    else next[world] = offset
    write(next)
  }
  return [all, set]
}

/** Sets `world`'s offset outside React (a shared Today link brings one). */
export function setDreamScarOffset(world: string, offset: number): void {
  const name = world.trim()
  if (!name || !Number.isInteger(offset) || offset < 0 || offset >= 5) return
  write({ ...current, [name]: offset })
}

/** The offset the player set for `world` (undefined when none), and a way to set or clear it. */
export function useDreamScarOffset(world: string): [number | undefined, (offset: number | null) => void] {
  const all = useSyncExternalStore(subscribe, () => current, () => current)
  const name = world.trim()
  const set = (offset: number | null) => {
    const next = { ...current }
    if (offset == null) delete next[name]
    else next[name] = offset
    write(next)
  }
  return [name ? all[name] : undefined, set]
}
