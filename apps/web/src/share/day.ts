/** The server day shared events are filed under, and the `w` tag that finds a world's day. */
import { lastServerSaveMs, serverParts } from '../lib/monsterChecks'
import { KIND } from './event'

/** The server day (YYYY-MM-DD) a moment belongs to: the date of the server save before it. */
export function serverDay(ms: number): string {
  const { year, month, day } = serverParts(lastServerSaveMs(ms))
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** A world's name as a key (trimmed, lowercase): names are matched however they're typed. */
export const worldKey = (world: unknown) => String(world ?? '').trim().toLowerCase()

/** `<world>:<day>`, lowercase: the `w` tag of everything shared about a world's day. */
export const worldDayTag = (world: string, day: string) => `${worldKey(world)}:${day}`

/** The Nostr filter for the day posts (`kinds/day.ts`) about `worlds` on `days` (default: today). */
export function worldDayFilter(worlds: string[], nowMs: number, days: string[] = [serverDay(nowMs)]) {
  return { kinds: [KIND.day], '#w': worlds.flatMap((w) => days.map((d) => worldDayTag(w, d))) }
}

const pad = (n: number) => String(n).padStart(2, '0')
/** A server day's parts as YYYY-MM-DD. */
export const ymd = (d: { year: number; month: number; day: number }) => `${d.year}-${pad(d.month)}-${pad(d.day)}`
