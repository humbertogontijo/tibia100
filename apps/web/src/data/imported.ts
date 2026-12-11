/**
 * What the player added by hand from what others shared (Today's Network → Receive, and share
 * links): guide answers per world, and Observer's facts (mini world changes, raids, events). Each
 * carries a stamp of who shared it (`SharedStamp`). Kept on this device until server save.
 *
 * With automatic receiving on (Account → Network) what others share shows live instead, and this is
 * cleared: turning it on replaces today's hand-picked data.
 */
import { useSyncExternalStore } from 'react'
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification, SharedStamp } from '@tibia100/tibia-observer'
import { serverDay } from '../share/day'

const KEY = 'tibia100.imported'

export type ImportedGuide = GuideReport & { from: SharedStamp }
export type Imported = {
  /** The server day it's for (YYYY-MM-DD); another day's is dropped. */
  day: string
  /** World (lower case) → world change → answer. */
  guide: Record<string, Record<string, ImportedGuide>>
  miniWorldChanges: MiniWorldChangeNotification[]
  raidAnnouncements: RaidAnnouncementNotification[]
  events: EventNotification[]
}

const UNKNOWN: SharedStamp = { via: 'nostr', pubkey: null, name: null }
const empty = (day: string): Imported => ({ day, guide: {}, miniWorldChanges: [], raidAnnouncements: [], events: [] })
const keyOf = (w: string) => w.trim().toLowerCase()

const listeners = new Set<() => void>()
let cache: { raw: string | null; day: string; value: Imported } | null = null

function read(): Imported {
  const day = serverDay(Date.now())
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    return cache?.day === day ? cache.value : empty(day)
  }
  if (cache && cache.raw === raw && cache.day === day) return cache.value
  let value = empty(day)
  try {
    const x = raw ? (JSON.parse(raw) as Imported) : null
    if (x && x.day === day) value = { ...empty(day), ...x }
  } catch {
    /* unreadable: nothing kept */
  }
  cache = { raw, day, value }
  return value
}

function write(value: Imported) {
  const raw = JSON.stringify(value)
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    /* kept in memory for this page */
  }
  cache = { raw, day: value.day, value }
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  const onStorage = (e: StorageEvent) => e.key === KEY && fn()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

export const readImported = read

/** What the player picked to add, stamped. A newer copy of the same thing replaces the older. */
export function addImported(
  world: string,
  add: { guide?: GuideReport[]; miniWorldChanges?: MiniWorldChangeNotification[]; raidAnnouncements?: RaidAnnouncementNotification[]; events?: EventNotification[] },
  /** Who shared it; null keeps each fact's own stamp (`sharedBy`). */
  from: SharedStamp | null,
): void {
  const cur = read()
  const k = keyOf(world)
  const guide = { ...cur.guide, [k]: { ...cur.guide[k] } }
  for (const g of add.guide ?? []) guide[k]![g.change] = { ...g, from: from ?? UNKNOWN }
  const stamp = <T extends { sharedBy?: SharedStamp }>(x: T) => ({ ...x, shared: true as const, sharedBy: from ?? x.sharedBy ?? UNKNOWN })
  const mwcKey = (m: MiniWorldChangeNotification) => `${keyOf(m.world)}|${m.notificationId}`
  const raidKey = (r: RaidAnnouncementNotification) => `${keyOf(r.worldName)}|${r.raidId}|${r.category}`
  const eventKey = (e: EventNotification) => `${e.eventCategory}|${e.eventTitle}|${e.eventSubtitle}`
  const merge = <T>(old: T[], next: T[], key: (x: T) => string) => [...old.filter((o) => !next.some((n) => key(n) === key(o))), ...next]
  write({
    day: cur.day,
    guide,
    miniWorldChanges: merge(cur.miniWorldChanges, (add.miniWorldChanges ?? []).map(stamp), mwcKey),
    raidAnnouncements: merge(cur.raidAnnouncements, (add.raidAnnouncements ?? []).map(stamp), raidKey),
    events: merge(cur.events, (add.events ?? []).map(stamp), eventKey),
  })
}

/** Forgets what was added from others: for `world` (its answers, mini world changes and raids), or everything. */
export function clearImported(world?: string): void {
  const cur = read()
  if (!world) return write(empty(cur.day))
  const k = keyOf(world)
  const guide = { ...cur.guide }
  delete guide[k]
  write({
    ...cur,
    guide,
    miniWorldChanges: cur.miniWorldChanges.filter((m) => keyOf(m.world) !== k),
    raidAnnouncements: cur.raidAnnouncements.filter((r) => keyOf(r.worldName) !== k),
  })
}

/** How many things were added from others for `world` (events count everywhere). */
export const importedCount = (x: Imported, world: string) => {
  const k = keyOf(world)
  return (
    Object.keys(x.guide[k] ?? {}).length +
    x.miniWorldChanges.filter((m) => keyOf(m.world) === k).length +
    new Set(x.raidAnnouncements.filter((r) => keyOf(r.worldName) === k).map((r) => r.raidId)).size +
    x.events.length
  )
}

export function useImported(): Imported {
  return useSyncExternalStore(subscribe, read, read)
}
