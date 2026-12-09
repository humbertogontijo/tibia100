/**
 * Per-browser preferences. Only conveniences live here: losing them (private window, cleared site
 * data) just falls back to the defaults.
 */
import { useReducer, useState, useSyncExternalStore } from 'react'
import { SCORE_PARTS, type ScorePart } from '@tibia100/shared/completion'

const PARTS_KEY = 'tibia100.score'
/** Before Echo Wardens could be left out on their own: a list of categories, Echo inside charm. */
const LEGACY_PARTS_KEY = 'tibia100.parts'
const listeners = new Set<() => void>()

function pick(list: unknown): ScorePart[] | null {
  if (!Array.isArray(list)) return null
  const picked = SCORE_PARTS.filter((k) => list.includes(k))
  return picked.length ? picked : null
}

function readParts(): ScorePart[] {
  try {
    const raw = localStorage.getItem(PARTS_KEY)
    if (raw) return pick(JSON.parse(raw)) ?? SCORE_PARTS
    const legacy = localStorage.getItem(LEGACY_PARTS_KEY)
    if (!legacy) return SCORE_PARTS
    const list = JSON.parse(legacy)
    // Echo Wardens counted wherever charm points did.
    return pick(Array.isArray(list) && list.includes('charm') ? [...list, 'echo'] : list) ?? SCORE_PARTS
  } catch {
    return SCORE_PARTS
  }
}

let current = readParts()

function setParts(next: ScorePart[]) {
  current = pick(next) ?? SCORE_PARTS
  try {
    if (current.length === SCORE_PARTS.length) localStorage.removeItem(PARTS_KEY)
    else localStorage.setItem(PARTS_KEY, JSON.stringify(current))
    localStorage.removeItem(LEGACY_PARTS_KEY)
  } catch {
    // Not saved; it still applies until the page reloads.
  }
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== PARTS_KEY && e.key !== LEGACY_PARTS_KEY) return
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
 * What the player counts towards their score: categories, plus Echo Wardens on their own (all by
 * default). At least one always stays on: turning off the last one is ignored.
 */
export function useScoreParts(): [ScorePart[], (k: ScorePart) => void, () => void] {
  const parts = useSyncExternalStore(subscribe, () => current, () => SCORE_PARTS)
  const toggle = (k: ScorePart) => {
    if (parts.includes(k)) {
      if (parts.length > 1) setParts(parts.filter((p) => p !== k))
    } else setParts([...parts, k])
  }
  return [parts, toggle, () => setParts(SCORE_PARTS)]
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

const SORT_PREFIX = 'tibia100.sort.'
/** Picks made this session, for when storage is unavailable. */
const choiceMemory = new Map<string, string>()

/**
 * One choice out of `allowed`, remembered under `key`. A remembered value that isn't in `allowed`
 * (any more) falls back to `fallback`.
 */
export function useStoredChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (v: T) => void] {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  let stored = choiceMemory.get(key)
  if (stored == null) {
    try {
      stored = localStorage.getItem(key) ?? undefined
    } catch {
      // Unavailable: the default applies.
    }
  }
  const value = stored != null && (allowed as readonly string[]).includes(stored) ? (stored as T) : fallback
  const set = (next: T) => {
    choiceMemory.set(key, next)
    try {
      if (next === fallback) localStorage.removeItem(key)
      else localStorage.setItem(key, next)
    } catch {
      // Not saved; it still applies until the page reloads.
    }
    bump()
  }
  return [value, set]
}

/** A list's sort, remembered per `scope` (e.g. "char.achievement"). */
export function useSortPref<T extends string>(scope: string, allowed: readonly T[], fallback: T): [T, (v: T) => void] {
  return useStoredChoice(SORT_PREFIX + scope, allowed, fallback)
}

/**
 * A remembered sort (`useSortPref`) that can also be reversed for the moment: `natural` gives each
 * order's own direction. Returns what `SortControl` takes (`value`, `onChange`, `dir`, `onFlip`)
 * and `flipped`, for the list to reverse itself. Picking another order un-reverses.
 */
export function useFlippableSort<T extends string>(scope: string, natural: Record<T, 'asc' | 'desc'>, fallback: T) {
  const [value, setValue] = useSortPref<T>(scope, Object.keys(natural) as T[], fallback)
  const [flipped, setFlipped] = useState(false)
  const flip = (d: 'asc' | 'desc'): 'asc' | 'desc' => (d === 'asc' ? 'desc' : 'asc')
  return {
    value,
    flipped,
    onChange: (v: T) => {
      setValue(v)
      setFlipped(false)
    },
    dir: flipped ? flip(natural[value]) : natural[value],
    onFlip: () => setFlipped((f) => !f),
  }
}
