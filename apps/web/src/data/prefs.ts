/**
 * Per-browser preferences. Only conveniences live here: losing them (private window, cleared site
 * data) just falls back to the defaults.
 */
import { useSyncExternalStore } from 'react'
import { COMPLETION_PARTS, type PartKey } from '@tibia100/shared/completion'

const PARTS_KEY = 'tibia100.parts'
const listeners = new Set<() => void>()

function readParts(): PartKey[] {
  try {
    const raw = localStorage.getItem(PARTS_KEY)
    if (!raw) return COMPLETION_PARTS
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return COMPLETION_PARTS
    const picked = COMPLETION_PARTS.filter((k) => list.includes(k))
    return picked.length ? picked : COMPLETION_PARTS
  } catch {
    return COMPLETION_PARTS
  }
}

let current = readParts()

function setParts(next: PartKey[]) {
  const picked = COMPLETION_PARTS.filter((k) => next.includes(k))
  current = picked.length ? picked : COMPLETION_PARTS
  try {
    if (current.length === COMPLETION_PARTS.length) localStorage.removeItem(PARTS_KEY)
    else localStorage.setItem(PARTS_KEY, JSON.stringify(current))
  } catch {
    // Not saved; it still applies until the page reloads.
  }
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== PARTS_KEY) return
    current = readParts()
    l()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

/**
 * The categories the player counts towards their score (all by default). At least one always
 * stays on: turning off the last one is ignored.
 */
export function useScoreParts(): [PartKey[], (k: PartKey) => void, () => void] {
  const parts = useSyncExternalStore(subscribe, () => current, () => COMPLETION_PARTS)
  const toggle = (k: PartKey) => {
    if (parts.includes(k)) {
      if (parts.length > 1) setParts(parts.filter((p) => p !== k))
    } else setParts([...parts, k])
  }
  return [parts, toggle, () => setParts(COMPLETION_PARTS)]
}

const RESETS_KEY = 'tibia100.resets'
const resetListeners = new Set<() => void>()

function readResets(): boolean {
  try {
    return localStorage.getItem(RESETS_KEY) === '1'
  } catch {
    return false
  }
}

let resets = readResets()

function subscribeResets(l: () => void) {
  resetListeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== RESETS_KEY) return
    resets = readResets()
    l()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    resetListeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

/**
 * Whether achievements behind a quest reset (the other side of Djinn War, Dreamer's Challenge…)
 * count towards the score and show in the planner. Off by default: they cost 50–100kk each.
 */
export function useCountResets(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribeResets, () => resets, () => false)
  const set = (next: boolean) => {
    resets = next
    try {
      if (next) localStorage.setItem(RESETS_KEY, '1')
      else localStorage.removeItem(RESETS_KEY)
    } catch {
      // Not saved; it still applies until the page reloads.
    }
    for (const l of resetListeners) l()
  }
  return [on, set]
}
