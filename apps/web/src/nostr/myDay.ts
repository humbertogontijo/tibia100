/**
 * What this browser posted today, per world: what's in the post and the content last sent, or that
 * the player deleted it (then automatic sharing leaves that world alone until they post by hand).
 * Kept in the main bundle so Network → Send knows whether there's a post to delete; `publishing.ts`
 * writes it.
 */
import { useSyncExternalStore } from 'react'
import type { DayShare } from '../share/kinds/day'
import { serverDay, worldKey } from '../share/day'

const DAY_KEY = 'tibia100.nostrDay'

export type MyWorldDay = { share: DayShare; sent: string | null; deleted?: boolean }
/** Today's post per world (lowercase). */
export type MyDays = { day: string; worlds: Record<string, MyWorldDay> }

export function readDays(day: string): MyDays {
  try {
    const s = JSON.parse(localStorage.getItem(DAY_KEY) ?? 'null') as MyDays | null
    if (s?.day === day && s.worlds && typeof s.worlds === 'object') return s
  } catch {
    // Started again.
  }
  return { day, worlds: {} }
}

const listeners = new Set<() => void>()
export function writeDays(d: MyDays) {
  try {
    localStorage.setItem(DAY_KEY, JSON.stringify(d))
  } catch {
    // Not kept: the next change sends the day again.
  }
  listeners.forEach((fn) => fn())
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Whether the player's `world` post today is out (`posted`), was deleted, or there is none. */
export function useMyDayPost(world: string): 'posted' | 'deleted' | null {
  return useSyncExternalStore(subscribe, () => {
    const w = readDays(serverDay(Date.now())).worlds[worldKey(world)]
    return w?.deleted ? 'deleted' : w?.sent ? 'posted' : null
  })
}
