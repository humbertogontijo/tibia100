/**
 * What this browser publishes: the player's day on a world as one post (`share/kinds/day.ts`), so
 * players vote on the day. What goes in it: the guide answers they input and the facts their own
 * Observer reports (never what others shared), automatically when the player turned that on
 * (Account → Network), or by hand from Today's Network → Send ({@link publishByHand}). Also their
 * public follows and their votes, and, for a key made here, its NIP-65 relay list (so other Nostr
 * apps know where its posts are, {@link publishRelayList}). Each event is signed with proof of work and goes through the
 * outbox (`client.ts`). Part of the lazy Nostr bundle.
 *
 * What's in each world's post today is kept here (`DAY_KEY`): each new thing is added to it, and the
 * post goes out again (replacing the last) only when it changed.
 */
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { AllNotifications, EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification, SharedRef } from '@tibia100/tibia-observer'
import { serverDay } from '../share/day'
import { KIND, seconds } from '../share/event'
import { addressOf, myVote, setMyVote, type Vote } from '../data/votes'
export { addressOf }
import { dayCodec, type DayShare } from '../share/kinds/day'
import { cleanEvent, cleanMwc, cleanRaid, eventKey, idOf } from '../share/kinds/observer'
import { makeLocalKey, myPubkey, publish, signWithPow } from './client'
import { nostrSettings } from './settings'

const DAY_KEY = 'tibia100.nostrDay'

/** Today's post per world (lowercase): what's in it, and the content last sent. */
type MyDays = { day: string; worlds: Record<string, { share: DayShare; sent: string | null }> }

function readDays(day: string): MyDays {
  try {
    const s = JSON.parse(localStorage.getItem(DAY_KEY) ?? 'null') as MyDays | null
    if (s?.day === day && s.worlds && typeof s.worlds === 'object') return s
  } catch {
    // Started again.
  }
  return { day, worlds: {} }
}
function writeDays(d: MyDays) {
  try {
    localStorage.setItem(DAY_KEY, JSON.stringify(d))
  } catch {
    // Not kept: the next change sends the day again.
  }
}

/** What goes into a world's post. */
export type DayAdd = { guide?: GuideReport[]; miniWorldChanges?: MiniWorldChangeNotification[]; raidAnnouncements?: RaidAnnouncementNotification[]; events?: EventNotification[] }

/** `share` with `add` in it: a newer reading of a change replaces the older; facts by their id. */
export function mergeDay(share: DayShare, add: DayAdd): DayShare {
  const guide = new Map(share.guide.map((g) => [g.change, g]))
  for (const g of add.guide ?? []) if (!guide.get(g.change) || guide.get(g.change)!.at <= g.at) guide.set(g.change, g)
  const mwc = new Map(share.miniWorldChanges.map((m) => [idOf(m.notificationId), m]))
  for (const m of add.miniWorldChanges ?? []) {
    const c = cleanMwc(m)
    if (c && c.world.toLowerCase() === share.world.toLowerCase()) mwc.set(idOf(c.notificationId), c)
  }
  const stageKey = (r: RaidAnnouncementNotification) => `${idOf(r.raidId)}|${r.category}`
  const raids = new Map(share.raidAnnouncements.map((r) => [stageKey(r), r]))
  for (const r of add.raidAnnouncements ?? []) {
    const c = cleanRaid([r])?.[0]
    if (c && c.worldName.toLowerCase() === share.world.toLowerCase()) raids.set(stageKey(c), c)
  }
  const events = new Map(share.events.map((e) => [eventKey(e), e]))
  for (const e of add.events ?? []) {
    const c = cleanEvent(e)
    if (c) events.set(eventKey(c), c)
  }
  return { ...share, guide: [...guide.values()], miniWorldChanges: [...mwc.values()], raidAnnouncements: [...raids.values()], events: [...events.values()] }
}

/** The player's own facts in an Observer answer (never what others shared), for `world`. */
export function ownFacts(all: Partial<AllNotifications>, world: string): DayAdd {
  const w = world.trim().toLowerCase()
  return {
    miniWorldChanges: (all.miniWorldChanges ?? []).filter((m) => !m.shared && String(m.world).trim().toLowerCase() === w),
    raidAnnouncements: (all.raidAnnouncements ?? []).filter((r) => !r.shared && String(r.worldName).trim().toLowerCase() === w),
    events: (all.events ?? []).filter((e) => !e.shared),
  }
}

let posting: Promise<unknown> = Promise.resolve()
/**
 * Adds `add` to the player's post of `world`'s day and sends it when that changed it: posted, left in
 * the outbox until a relay answers, or already out as it is. One at a time, so each post has all.
 */
function addToDay(world: string, add: DayAdd): Promise<'posted' | 'queued' | 'already'> {
  const run = async (): Promise<'posted' | 'queued' | 'already'> => {
    const now = Date.now()
    const day = serverDay(now)
    const name = world.trim()
    const k = name.toLowerCase()
    const days = readDays(day)
    const was = days.worlds[k] ?? { share: { world: name, day, guide: [], miniWorldChanges: [], raidAnnouncements: [], events: [] }, sent: null }
    const share = mergeDay(was.share, add)
    const event = dayCodec.toEvent(share, now)
    const empty = share.guide.length + share.miniWorldChanges.length + share.raidAnnouncements.length + share.events.length === 0
    if (empty || event.content === was.sent) {
      days.worlds[k] = { share, sent: was.sent }
      writeDays(days)
      return 'already'
    }
    const signed = await signWithPow(event)
    if (!signed) return 'already'
    void publishRelayList()
    const took = await publish([signed])
    // Sent or queued (the outbox sends it by itself): either way it's out as it is now.
    const after = readDays(day)
    after.worlds[k] = { share, sent: event.content }
    writeDays(after)
    return took ? 'posted' : 'queued'
  }
  const next = posting.then(run, run)
  posting = next.catch(() => {})
  return next
}

/** Adds guide answers just input on `world` to the day's post (nothing unless sharing is automatic). */
export async function publishGuide(world: string, reports: GuideReport[]): Promise<void> {
  if (!nostrSettings().share || !reports.length) return
  await addToDay(world, { guide: reports })
}

/** Adds the player's own facts from an Observer poll to each of `worlds`' posts (nothing unless sharing is automatic). */
export async function publishFacts(all: Partial<AllNotifications>, worlds: string[]): Promise<void> {
  if (!nostrSettings().share) return
  for (const w of new Set(worlds.map((x) => x.trim()).filter(Boolean))) await addToDay(w, ownFacts(all, w))
}

/**
 * Posts `world`'s day by hand (Network → Send): the guide answers input today and the facts in the
 * player's own Observer answer (`all`). Makes a key here when there is none.
 */
export async function publishByHand(world: string, reports: GuideReport[], all: Partial<AllNotifications> | null): Promise<'posted' | 'queued' | 'already'> {
  if (!(await myPubkey())) makeLocalKey()
  return addToDay(world, { guide: reports, ...(all ? ownFacts(all, world) : {}) })
}

/** The `d` of the list of players this key followers (NIP-51 follow set): public, so followers rank sharers for everyone. */
export const FOLLOWS_D = 'tibia100-follows'

let following: Promise<void> | null = null
/** Publishes the players followed here, as they are now (the newest list replaces the last). Needs a key. */
export async function publishFollows(): Promise<void> {
  // One at a time: quick toggles end with the latest list.
  await following
  following = (async () => {
    const signed = await signWithPow({
      kind: KIND.followSet,
      created_at: seconds(Date.now()),
      tags: [['d', FOLLOWS_D], ['title', 'Tibia100 follows'], ...nostrSettings().followed.map((p) => ['p', p]), ['alt', 'Players followed on Tibia100']],
      content: '',
    })
    if (signed) await publish([signed])
    void publishRelayList()
  })().finally(() => {
    following = null
  })
  return following
}


/**
 * Votes on a player's shared day: "right" (`+`) or "wrong" (`-`), a NIP-25 reaction pointing at
 * their post (`a`, which stays as the post is sent again; `e`, the version seen) and its author, with
 * proof of work. Readers count each voter's newest reaction only, so taking a vote back (null) is a
 * newer one that says nothing (`0`): no deletion needed, and no relay has to honor one. Needs a key.
 */
export async function castVote(ref: SharedRef, vote: Vote | null): Promise<void> {
  const address = addressOf(ref)
  const prev = myVote(address)
  const now = Date.now()
  // Shown at once.
  setMyVote(address, vote ? { vote, at: now, on: ref.id } : null)
  const e = await signWithPow({
    kind: KIND.reaction,
    created_at: seconds(now),
    tags: [['e', ref.id], ['a', address], ['p', ref.pubkey], ['k', String(ref.kind)]],
    content: vote === 'right' ? '+' : vote === 'wrong' ? '-' : '0',
  })
  if (!e) return setMyVote(address, prev ?? null)
  await publish([e])
  void publishRelayList()
}

const RELAY_LIST_SENT = 'tibia100.nostrRelayListSent'
let listing: Promise<void> | null = null

/**
 * For a key made here, publishes its relays as its NIP-65 list (kind 10002) when they changed since
 * last sent: other Nostr apps then know where its posts are. A key brought from elsewhere keeps its
 * own list (Account can add its relays here instead). Called after each publish, and when the relays change.
 */
export function publishRelayList(): Promise<void> {
  listing ??= (async () => {
    const s = nostrSettings()
    if (s.signer !== 'local' || !s.madeHere) return
    const pk = await myPubkey()
    if (!pk) return
    const want = `${pk}|${s.relays.join()}`
    if (localStorage.getItem(RELAY_LIST_SENT) === want) return
    const e = await signWithPow({ kind: KIND.relayList, created_at: seconds(Date.now()), tags: s.relays.map((r) => ['r', r]), content: '' })
    if (!e) return
    // Queued counts as sent: the outbox sends it by itself.
    await publish([e])
    localStorage.setItem(RELAY_LIST_SENT, want)
  })()
    .catch(() => {})
    .finally(() => {
      listing = null
    })
  return listing
}
