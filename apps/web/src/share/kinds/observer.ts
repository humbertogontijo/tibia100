/**
 * World facts Tibia Observer reported to a player with Observer linked, as they're shared for
 * players without it (inside a day post, `day.ts`): mini world changes, raids and events. Nothing
 * about them is kept on our side (the Worker keeps nothing).
 *
 * Only world facts, picked field by field from Observer's answer: never the account's rules
 * (`ruleIds`) or anything else about who asked. Each is in Observer's own shape, so readers merge it
 * into an Observer answer as is (`shared: true`).
 */
import type { EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification } from '@tibia100/tibia-observer'

const WORLD = /^[A-Z][A-Za-z' -]{1,30}$/

const str = (v: unknown, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
export const idOf = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 64) : '')
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

// ---- mini world changes

/** A mini world change as shared: Observer's notification without its rules. */
export function cleanMwc(m: Partial<MiniWorldChangeNotification>): MiniWorldChangeNotification | null {
  const world = str(m.world, 30)
  const id = idOf(m.notificationId)
  if (!WORLD.test(world) || !id) return null
  return { notificationId: m.notificationId as number, world, title: str(m.title), body: str(m.body, 1000), ruleIds: [] }
}

// ---- raids

/** A raid's stages as shared: Observer's notifications without their rules, in a fixed order. */
export function cleanRaid(stages: Partial<RaidAnnouncementNotification>[]): RaidAnnouncementNotification[] | null {
  const out: RaidAnnouncementNotification[] = []
  for (const r of stages) {
    const worldName = str(r.worldName, 30)
    if (!WORLD.test(worldName) || !idOf(r.raidId)) continue
    const raidTypeId = num(r.raidTypeId)
    out.push({
      raidId: r.raidId as string | number,
      ...(raidTypeId != null ? { raidTypeId } : {}),
      category: str(r.category, 32),
      announcementDate: str(r.announcementDate, 40),
      startDate: str(r.startDate, 40),
      worldName,
      areaName: str(r.areaName, 120),
      subareaName: str(r.subareaName, 120) || null,
      ruleIds: [],
    })
  }
  if (!out.length || new Set(out.map((r) => `${r.worldName}|${idOf(r.raidId)}`)).size !== 1) return null
  return out.sort((a, b) => a.announcementDate.localeCompare(b.announcementDate) || String(a.category).localeCompare(String(b.category)))
}

// ---- events

export function cleanEvent(e: Partial<EventNotification>): EventNotification | null {
  const out = { eventCategory: str(e.eventCategory, 64), eventTitle: str(e.eventTitle), eventSubtitle: str(e.eventSubtitle) }
  return eventKey(out) ? out : null
}

/** By its title: the subtitle ("Starts today", "Ends tomorrow") changes from day to day. */
export const eventKey = (e: EventNotification) => norm(e.eventTitle || e.eventSubtitle || e.eventCategory).slice(0, 64)
