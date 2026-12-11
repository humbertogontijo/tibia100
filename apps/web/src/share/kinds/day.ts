/**
 * One player's day on one world (kind 36107): everything they share about it in one post, so
 * players vote on the day (right or wrong), not on each thing in it. A newer post from the same
 * player replaces the older (addressable, same `d`), so the day grows as they input more.
 *
 * - `d` and `w`: `<world>:<server day>`, lowercase (`antica:2026-12-10`). Relays index single-letter
 *   tags, so one filter reads a world's day, or a run of days (the calendar).
 * - `world`, `day`, `expiration` (NIP-40: {@link DAY_KEEP_DAYS} days, so the calendar can read the
 *   days past), `alt`.
 * - `content`: JSON `{ guide, miniWorldChanges, raids, events, dreamScar? }`: what Guide NPCs said
 *   about world changes (as input from the game), what the player's Observer reported
 *   (`observer.ts`), and in a link the world's Dream Scar turn as the player set it.
 *
 * The same post is what a share link carries (`../link.ts`, signed or not), so a link and the
 * network bring the same thing.
 *
 * Reading checks everything again: a guide answer counts only with a sentence the game says for
 * that change, read on that day; facts are cleaned field by field and must be on that world.
 */
import type { EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification } from '@tibia100/tibia-observer'
import { GUIDE_ANSWERS, type GuideReport } from '@tibia100/shared/worldStatus'
import { serverDay, worldDayTag } from '../day'
import { KIND, seconds, tagValue, type ShareCodec } from '../event'
import { cleanEvent, cleanMwc, cleanRaid, eventKey, idOf } from './observer'

export type DayShare = {
  world: string
  /** The server day (YYYY-MM-DD). */
  day: string
  guide: GuideReport[]
  miniWorldChanges: MiniWorldChangeNotification[]
  /** Every raid's stages, one after another. */
  raidAnnouncements: RaidAnnouncementNotification[]
  events: EventNotification[]
  /** The world's Dream Scar turn as the player set it (an offset 0–4, `data/dreamScar.ts`); links only. */
  dreamScar?: number | null
}

/** How long a day post stays readable (the calendar shows a month and a bit). */
export const DAY_KEEP_DAYS = 45
const DAY_MS = 24 * 3_600_000
const WORLD = /^[A-Z][A-Za-z' -]{1,30}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
/** A reading may be this far ahead of the post's time. */
const SKEW_MS = 120_000

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const dreamScarOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 5 ? v : null)

/** A guide answer as the game says it, read on `day`; null when it isn't one. */
function checkGuide(raw: unknown, day: string, latestMs: number): GuideReport | null {
  if (!raw || typeof raw !== 'object') return null
  const g = raw as Partial<GuideReport>
  const change = GUIDE_ANSWERS.find((c) => c.change === g.change)
  const says = Array.isArray(g.says) ? g.says[0] : undefined
  const at = typeof g.at === 'string' ? Date.parse(g.at) : NaN
  if (!change || typeof says !== 'string' || !change.says.includes(says) || !Number.isFinite(at)) return null
  if (serverDay(at) !== day || at > latestMs) return null
  const count = typeof g.count === 'number' && Number.isInteger(g.count) && g.count >= 0 && g.count < 1e6 ? g.count : undefined
  return { change: change.change, at: new Date(at).toISOString(), says: [says], ...(count != null ? { count } : {}) }
}

/** Every raid's stages, grouped by raid and cleaned. */
function raidsOf(stages: Partial<RaidAnnouncementNotification>[]): RaidAnnouncementNotification[][] {
  const by = new Map<string, Partial<RaidAnnouncementNotification>[]>()
  for (const r of stages) {
    const k = idOf(r.raidId)
    if (k) by.set(k, [...(by.get(k) ?? []), r])
  }
  return [...by.values()].map(cleanRaid).filter((r): r is RaidAnnouncementNotification[] => !!r)
}

export const dayCodec: ShareCodec<DayShare> = {
  kind: KIND.day,

  toEvent(v, nowMs) {
    const world = v.world.trim()
    const tag = worldDayTag(world, v.day)
    const guide = v.guide.map((g) => checkGuide(g, v.day, nowMs + SKEW_MS)).filter((g): g is GuideReport => !!g)
    const miniWorldChanges = v.miniWorldChanges
      .map(cleanMwc)
      .filter((m): m is MiniWorldChangeNotification => !!m && same(m.world, world))
      .map(({ ruleIds: _, ...m }) => m)
    const raids = raidsOf(v.raidAnnouncements.filter((r) => same(String(r.worldName), world))).flatMap((stages) => stages.map(({ ruleIds: _, ...r }) => r))
    const events = v.events.map(cleanEvent).filter((e): e is EventNotification => !!e)
    return {
      kind: KIND.day,
      created_at: seconds(nowMs),
      tags: [
        ['d', tag],
        ['w', tag],
        ['world', world],
        ['day', v.day],
        ['expiration', String(seconds(nowMs + DAY_KEEP_DAYS * DAY_MS))],
        ['alt', `Tibia: what a player saw on ${world} on ${v.day}`],
      ],
      content: JSON.stringify({
        guide: [...guide].sort((a, b) => a.change.localeCompare(b.change)),
        miniWorldChanges,
        raids,
        events,
        ...(dreamScarOf(v.dreamScar) != null ? { dreamScar: v.dreamScar } : {}),
      }),
    }
  },

  fromEvent(e, nowMs) {
    if (e.kind !== KIND.day) return null
    const expires = tagValue(e, 'expiration')
    if (expires != null && Number(expires) * 1000 <= nowMs) return null
    const world = tagValue(e, 'world')?.trim() ?? ''
    const day = tagValue(e, 'day') ?? ''
    if (!WORLD.test(world) || !DAY.test(day) || day > serverDay(nowMs)) return null
    const tag = worldDayTag(world, day)
    if (tagValue(e, 'd') !== tag || tagValue(e, 'w') !== tag) return null
    let raw: Record<string, unknown>
    try {
      raw = JSON.parse(e.content) as Record<string, unknown>
    } catch {
      return null
    }
    if (!raw || typeof raw !== 'object') return null
    const list = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as unknown[]) : [])
    // A reading can't be later than the post.
    const latest = e.created_at * 1000 + SKEW_MS
    const guide = new Map<string, GuideReport>()
    for (const x of list('guide')) {
      const g = checkGuide(x, day, latest)
      if (g && (!guide.get(g.change) || guide.get(g.change)!.at < g.at)) guide.set(g.change, g)
    }
    const mwc = new Map<string, MiniWorldChangeNotification>()
    for (const x of list('miniWorldChanges')) {
      const m = cleanMwc((x ?? {}) as Partial<MiniWorldChangeNotification>)
      if (m && same(m.world, world)) mwc.set(idOf(m.notificationId), m)
    }
    const raids = raidsOf(list('raids').filter((x) => x && typeof x === 'object') as Partial<RaidAnnouncementNotification>[]).filter((r) => same(r[0]!.worldName, world))
    const events = new Map<string, EventNotification>()
    for (const x of list('events')) {
      const ev = cleanEvent((x ?? {}) as Partial<EventNotification>)
      if (ev) events.set(eventKey(ev), ev)
    }
    const dreamScar = dreamScarOf(raw.dreamScar)
    return { world, day, guide: [...guide.values()], miniWorldChanges: [...mwc.values()], raidAnnouncements: raids.flat(), events: [...events.values()], ...(dreamScar != null ? { dreamScar } : {}) }
  },
}
