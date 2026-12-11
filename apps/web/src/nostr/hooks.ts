/**
 * The Nostr layer as the rest of the site sees it: small, and in the main bundle. Each call loads
 * the Nostr bundle (`client.ts`, `shared.ts`, `publishing.ts`) only when used: reading when a page
 * shows what others shared, publishing when the matching switch is on (`settings.ts`).
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { AllNotifications, EventNotification, SharedRef } from '@tibia100/tibia-observer'
import type { Vote } from '../data/votes'
import type { Sharer, SharedWorldDay } from './shared'
import { worldKey } from '../share/day'
import { addImported, clearImported, readImported, useImported } from '../data/imported'
import { nostrSettings, setMuted, setNostrSettings, setFollowed, useNostrSettings } from './settings'

/**
 * How often a shown world's day is asked for again. Watched live (below), that's a cache hit; with
 * the subscription down, `shared.ts` reads again after 50 s, so the Observer engine's minute read is shared.
 */
const REFRESH_MS = 60_000

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const days = new Map<string, { at: number; day: SharedWorldDay | null; loading?: Promise<void> }>()
const keyOf = worldKey

function loadDay(world: string, force = false): Promise<void> {
  const k = keyOf(world)
  const hit = days.get(k)
  if (hit?.loading) return hit.loading
  const loading = import('./shared')
    .then((m) => m.loadWorldDays([world], Date.now(), force))
    .then((list) => list[0] ?? null)
    .catch(() => hit?.day ?? null)
    .then((day) => {
      days.set(k, { at: Date.now(), day })
      emit()
    })
  days.set(k, { at: hit?.at ?? 0, day: hit?.day ?? null, loading })
  return loading
}

// ---- live: one relay subscription for the worlds shown (Today) and the Observer engine's worlds

/** Worlds Today shows (lowercase → name and how many ask), and the engine's. */
const pageWorlds = new Map<string, { name: string; n: number }>()
let engineWorlds: string[] = []
let stopLive: (() => void) | null = null
let liveKey = ''
let liveGen = 0

const wantedWorlds = () => {
  const all = new Map<string, string>()
  for (const [k, { name }] of pageWorlds) all.set(k, name)
  for (const w of engineWorlds) all.set(keyOf(w), w.trim())
  return [...all.values()].sort()
}

/** The engine merges what's shared into Observer's answer: have it merge again (no Observer call). */
const tellEngine = () => void import('../observer/engine').then((m) => m.observerSend({ type: 'sharedChanged' })).catch(() => {})

/**
 * Opens, moves or closes the live subscription to match the worlds wanted. None with automatic
 * receiving off or the tab hidden (reads then fall back to `shared.ts`'s cache times). `force`
 * opens it again after every relay dropped it.
 */
function rewatch(force = false): void {
  const hidden = typeof document !== 'undefined' && document.hidden
  const names = nostrSettings().autoPull && !hidden ? wantedWorlds() : []
  const key = names.join('|')
  if (key === liveKey && (stopLive || !key) && !force) return
  const gen = ++liveGen
  stopLive?.()
  stopLive = null
  liveKey = key
  if (!names.length) return
  void import('./shared').then((m) => {
    if (gen !== liveGen) return
    stopLive = m.watchWorlds(
      names,
      (list) => {
        for (const d of list) days.set(keyOf(d.world), { at: Date.now(), day: d })
        emit()
        tellEngine()
      },
      () => {
        // Every relay dropped it: reads go back to the cache times; the next refresh tries again.
        if (gen === liveGen) stopLive = null
      },
    )
  })
}

// Hidden, the subscription closes; shown again, it opens from server save, so what was posted meanwhile comes too.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => rewatch())

function watchPage(world: string): () => void {
  const k = keyOf(world)
  const hit = pageWorlds.get(k)
  pageWorlds.set(k, { name: world.trim(), n: (hit?.n ?? 0) + 1 })
  rewatch()
  return () => {
    const now = pageWorlds.get(k)
    if (now && now.n > 1) pageWorlds.set(k, { ...now, n: now.n - 1 })
    else pageWorlds.delete(k)
    rewatch()
  }
}

/** What other players shared today about `world`, live (null until loaded, or with automatic receiving off). */
export function useSharedWorldDay(world: string): SharedWorldDay | null {
  const { followed, mutes, autoPull } = useNostrSettings()
  const w = world.trim()
  // Who counts changed: weigh the answers again (`shared.ts` reads again for a new trust).
  const trust = `${followed.join()}|${mutes.join()}`
  useEffect(() => {
    if (!w || !autoPull) return
    void loadDay(w)
    const unwatch = watchPage(w)
    const id = window.setInterval(() => {
      void loadDay(w)
      if (!stopLive) rewatch(true)
    }, REFRESH_MS)
    return () => {
      window.clearInterval(id)
      unwatch()
    }
  }, [w, trust, autoPull])
  const day = useSyncExternalStore(subscribe, () => (w ? (days.get(keyOf(w))?.day ?? null) : null))
  return autoPull ? day : null
}

/**
 * Who shared what about `world` today, by player (Network → Receive), leaving out the player's own
 * key: what they send isn't something to receive back. Throws when no relay answered.
 */
export async function searchSharers(world: string): Promise<Sharer[]> {
  const [{ loadSharers }, { myPubkey }] = await Promise.all([import('./shared'), import('./client')])
  const [sharers, me] = await Promise.all([loadSharers(world), myPubkey().catch(() => null)])
  return me ? sharers.filter((s) => s.from.pubkey !== me) : sharers
}

/** Has the Observer engine poll again now, so what was added or switched shows without waiting a minute. */
const repoll = () => void import('../observer/engine').then((m) => m.observerSend({ type: 'pollNow' })).catch(() => {})

/**
 * Automatic receiving on or off. Turning it on clears today's hand-picked data (what others share
 * then shows live instead).
 */
export function setAutoPull(on: boolean): void {
  if (on) clearImported()
  setNostrSettings({ autoPull: on })
  repoll()
}

/** Adds what the player picked from others' shares (stamped), and shows it at once. */
export function importShared(...args: Parameters<typeof addImported>): void {
  addImported(...args)
  repoll()
}

/** Forgets what was added from others (for `world`, or all). */
export function clearShared(world?: string): void {
  clearImported(world)
  repoll()
}

/** Reads `world`'s shared day again now (after publishing to it). */
export const refreshSharedDay = (world: string) => (nostrSettings().autoPull ? loadDay(world, true) : Promise.resolve())

/**
 * Observer's facts others shared today, in Observer's shape (`shared: true`), for the engine: the
 * mini world changes and raids on `worlds`, and today's events. With automatic receiving off, what
 * the player added by hand (`data/imported.ts`), and nothing is asked of a relay.
 */
export async function sharedFacts(worlds: string[]): Promise<Pick<AllNotifications, 'miniWorldChanges' | 'raidAnnouncements' | 'events'>> {
  const auto = nostrSettings().autoPull
  if (engineWorlds.join('|') !== (auto ? worlds : []).join('|')) {
    engineWorlds = auto ? [...worlds] : []
    rewatch()
  } else if (auto && worlds.length && !stopLive) rewatch(true)
  if (!auto) {
    const x = readImported()
    const want = new Set(worlds.map(keyOf))
    return {
      miniWorldChanges: x.miniWorldChanges.filter((m) => want.has(keyOf(m.world))),
      raidAnnouncements: x.raidAnnouncements.filter((r) => want.has(keyOf(r.worldName))),
      events: x.events,
    }
  }
  const list = worlds.length ? await (await import('./shared')).loadWorldDays(worlds) : []
  for (const d of list) days.set(keyOf(d.world), { at: Date.now(), day: d })
  emit()
  // Events aren't per world: each once, as the first world's players saw it.
  const events = new Map(list.flatMap((d) => d.events).reverse().map((e) => [`${e.eventCategory}|${e.eventTitle}`, e]))
  return {
    miniWorldChanges: list.flatMap((d) => d.miniWorldChanges),
    raidAnnouncements: list.flatMap((d) => d.raidAnnouncements),
    events: [...events.values()],
  }
}

/**
 * Events players on `world` shared for server days `from`..`to` (the calendar), live; with automatic
 * receiving off, today's added by hand.
 */
export function useSharedEvents(world: string, from: string, to: string): { day: string; event: EventNotification }[] {
  const { autoPull } = useNostrSettings()
  const k = `${keyOf(world)}|${from}|${to}`
  const imported = useImported()
  useEffect(() => {
    if (!autoPull || !world.trim() || events.get(k)) return
    events.set(k, [])
    void import('./shared')
      .then((m) => m.loadEvents(world, from, to))
      .then((list) => {
        events.set(k, list)
        emit()
      })
      .catch(() => events.delete(k))
  }, [k, world, from, to, autoPull])
  const live = useSyncExternalStore(subscribe, () => events.get(k) ?? NONE)
  const byHand = useMemo(() => (imported.day >= from && imported.day <= to ? imported.events.map((event) => ({ day: imported.day, event })) : NONE), [imported, from, to])
  return autoPull ? live : byHand
}
const events = new Map<string, { day: string; event: EventNotification }[]>()
const NONE: { day: string; event: EventNotification }[] = []

/** Adds guide answers just input to the player's day post, when sharing is automatic; never fails the caller. */
export function publishGuideLater(world: string, reports: GuideReport[]): void {
  if (!nostrSettings().share || !reports.length) return
  void import('./publishing')
    .then((m) => m.publishGuide(world, reports))
    .then(() => refreshSharedDay(world))
    .catch(() => {})
}

/** Adds the player's own facts from an Observer poll to their day posts, when sharing is automatic; never fails the caller. */
export function publishFactsLater(all: Partial<AllNotifications>, worlds: string[]): void {
  if (!nostrSettings().share) return
  void import('./publishing')
    .then((m) => m.publishFacts(all, worlds))
    .catch(() => {})
}

/** Posts the player's own day on `world` by hand (Network → Send): posted, waiting in the outbox for a relay, or already out as it is. */
export async function shareDayByHand(world: string, reports: GuideReport[], all: Partial<AllNotifications> | null): Promise<'posted' | 'queued' | 'already'> {
  const result = await (await import('./publishing')).publishByHand(world, reports, all)
  void refreshSharedDay(world)
  return result
}

/** Deletes the player's post of `world`'s day (Network → Send), then reads the world's day again. */
export async function deleteMyDay(world: string): Promise<'deleted' | 'queued' | 'none'> {
  const result = await (await import('./publishing')).deleteDay(world)
  void refreshSharedDay(world)
  return result
}

/**
 * Follows a player (their shares come first here, and the follow is public: it ranks them for everyone)
 * or unfollows. Makes a key here when there is none (the caller asked the player first).
 */
export async function followPlayer(pubkey: string, on: boolean): Promise<void> {
  setFollowed(pubkey, on)
  if (nostrSettings().signer == null) (await import('./client')).makeLocalKey()
  await (await import('./publishing')).publishFollows().catch(() => {})
}

/** The relays changed: a key made here publishes its new NIP-65 list. */
export function relaysChanged(): void {
  const s = nostrSettings()
  if (s.signer === 'local' && s.madeHere) void import('./publishing').then((m) => m.publishRelayList()).catch(() => {})
}

/** Reads the key's own Nostr follow and mute lists again now (a key brought from elsewhere). */
export const refreshProfileLists = () => import('./shared').then((m) => m.refreshProfileLists(true))

/** Mutes a player; a followed one is unfollowed, publicly too. */
export function mutePlayer(pubkey: string): void {
  const was = nostrSettings().followed.includes(pubkey)
  setMuted(pubkey, true)
  if (was && nostrSettings().signer != null) void import('./publishing').then((m) => m.publishFollows()).catch(() => {})
}

/** Votes on a player's shared day (right / wrong), or takes the vote back (null). Makes a key here when there is none (the caller asked first). */
export async function voteOn(ref: SharedRef, vote: Vote | null): Promise<void> {
  if (nostrSettings().signer == null) (await import('./client')).makeLocalKey()
  await (await import('./publishing')).castVote(ref, vote).catch(() => {})
}
