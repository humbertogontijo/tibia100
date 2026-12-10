/**
 * The game's current worlds: the one list every world picker uses. Read from TibiaData (which
 * answers any origin), kept in localStorage and read again once a day, so worlds that open or are
 * merged away show up the same day. Offline, the saved list stands.
 */
import { useEffect, useState } from 'react'
import { fetchWorldNames } from '@tibia100/tibiadata'

const KEY = 'tibia100.worlds.v1'
/** Read the list again after this long. */
const REFRESH_MS = 24 * 3600_000

type Saved = { at: number; worlds: string[] }

function readSaved(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    return saved && Array.isArray(saved.worlds) && saved.worlds.length ? saved : null
  } catch {
    return null
  }
}

let pending: Promise<string[]> | null = null

function refresh(): Promise<string[]> {
  pending ??= fetchWorldNames()
    .then((worlds) => {
      try {
        localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), worlds } satisfies Saved))
      } catch {
        /* storage full or blocked: read again next visit */
      }
      return worlds
    })
    .finally(() => {
      pending = null
    })
  return pending
}

/** The current worlds, sorted: the saved list at once, then TibiaData's when it is a day old. Empty
 * until the first read lands (and offline before any). */
export function useWorlds(): string[] {
  const [worlds, setWorlds] = useState<string[]>(() => readSaved()?.worlds ?? [])
  useEffect(() => {
    const saved = readSaved()
    if (saved && Date.now() - saved.at < REFRESH_MS) return
    let live = true
    refresh().then(
      (w) => live && setWorlds(w),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  return worlds
}
