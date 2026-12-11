/**
 * Reading what other players shared, from the relays: each player's post of a world's day
 * (`share/kinds/day.ts`: guide answers, mini world changes, raids, events), for Today, the calendar
 * and Network → Receive. Every post goes through the codec, then the trust rules (`trust.ts`).
 * Players vote on a day, so votes are read per post. Part of the lazy Nostr bundle.
 *
 * Today's posts are kept per world as they're read; {@link watchWorlds} keeps a relay subscription
 * open for the worlds shown, so a new post is weighed in when it arrives instead of at the next read.
 */
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification, SharedStamp, Votes } from '@tibia100/tibia-observer'
import { serverDay, worldDayFilter, worldKey, ymd } from '../share/day'
import { KIND, seconds, tagValues, type SignedEvent } from '../share/event'
import { dayCodec, type DayShare } from '../share/kinds/day'
import { eventKey } from '../share/kinds/observer'
import { lastServerSaveMs } from '../lib/monsterChecks'
import { listen, myPubkey, powOf, query } from './client'
import { effectiveLists, profileLists, setProfileLists } from './profileLists'
import { addressOf, FOLLOWS_D } from './publishing'
import { nostrSettings } from './settings'
import { pickFacts, pickGuide, refOf, stampOf, standing, type SharedGuide, type SharerOrder, type TrustContext } from './trust'
import { knownVerified, verifyAuthors, type VerifiedCharacter } from './verify'

export type SharedWorldDay = {
  world: string
  /** The day it is for (YYYY-MM-DD): a day read before server save is yesterday's. */
  day: string
  guide: Record<string, SharedGuide>
  miniWorldChanges: ReturnType<typeof pickFacts>['miniWorldChanges']
  raidAnnouncements: ReturnType<typeof pickFacts>['raidAnnouncements']
  /** Today's events, as players on this world saw them. */
  events: EventNotification[]
}

/** A day post, read and checked. */
type Post = { event: SignedEvent; share: DayShare }

/** The day posts among `events` (each author's newest per world and day; relays may hold older ones). */
function postsOf(events: SignedEvent[], nowMs: number): Post[] {
  const newest = new Map<string, Post>()
  for (const event of events) {
    const share = dayCodec.fromEvent(event, nowMs)
    if (!share) continue
    const k = `${event.pubkey}|${share.world.toLowerCase()}|${share.day}`
    if ((newest.get(k)?.event.created_at ?? -1) < event.created_at) newest.set(k, { event, share })
  }
  return [...newest.values()]
}

const low = worldKey
const same = (a: string, b: string) => low(a) === low(b)

/**
 * Deletions (NIP-09) of day posts seen so far: each address, and when its author last deleted it
 * (seconds). Only the author's own count. Relays that honor them already dropped the posts; this
 * covers those that don't, and posts a live subscription replays.
 */
const deletions = new Map<string, number>()

/** Notes `events`' deletions; true when one was new. */
function noteDeletions(events: SignedEvent[]): boolean {
  let fresh = false
  for (const e of events)
    if (e.kind === KIND.deletion)
      for (const a of tagValues(e, 'a'))
        if (a.split(':')[1] === e.pubkey && (deletions.get(a) ?? -1) < e.created_at) {
          deletions.set(a, e.created_at)
          fresh = true
        }
  return fresh
}

const deletionFilter = (sinceMs: number) => ({ kinds: [KIND.deletion], '#k': [String(KIND.day)], since: seconds(sinceMs) })

/** Deleted by its author at or after it was posted (NIP-09: a deletion covers every version up to its own time). */
const deleted = (p: Post) => (deletions.get(addressOf(refOf(p.event))) ?? -1) >= p.event.created_at

/** The day posts matching `filter`, without those their author deleted since `sinceMs`. */
async function readPosts(filter: ReturnType<typeof worldDayFilter>, nowMs: number, sinceMs: number): Promise<Post[]> {
  const [events, found] = await Promise.all([query(filter), query(deletionFilter(sinceMs)).catch(() => [] as SignedEvent[])])
  noteDeletions(found)
  return postsOf(events, nowMs).filter((p) => !deleted(p))
}

/** Whether the key in use came from elsewhere, so its own Nostr lists count (`profileLists.ts`). */
const broughtKey = () => {
  const s = nostrSettings()
  return s.signer != null && !s.madeHere
}

function context(verified: Map<string, VerifiedCharacter[]>): TrustContext {
  const s = nostrSettings()
  const { followed, mutes } = effectiveLists(s.followed, s.mutes, broughtKey() ? profileLists() : null)
  return {
    followed,
    mutes,
    // A world's own characters for its facts; any verified character for events (not per world).
    verifiedOn: (pk, world) => (verified.get(pk) ?? []).find((c) => !world || same(c.world, world))?.name ?? null,
    pow: powOf,
  }
}

/** How often a brought key's own follow and mute lists are read again. */
const PROFILE_LISTS_MS = 24 * 3600_000
let readingLists: Promise<void> | null = null

/**
 * Reads the key's own Nostr follow list (kind 3) and public mute list (kind 10000), when the key was
 * brought from elsewhere and they're older than {@link PROFILE_LISTS_MS} (or `force`). Forgets them
 * for a key made here, or none. Never fails.
 */
export function refreshProfileLists(force = false): Promise<void> {
  readingLists ??= (async () => {
    const pk = broughtKey() ? await myPubkey() : null
    if (!pk) return setProfileLists(null)
    const had = profileLists(pk)
    if (!force && had && Date.now() - had.at < PROFILE_LISTS_MS) return
    const found = await query({ kinds: [KIND.contacts, KIND.muteList], authors: [pk] })
    const newest = (kind: number) => found.filter((e) => e.kind === kind).sort((a, b) => b.created_at - a.created_at)[0]
    const ps = (e: SignedEvent | undefined) => [...new Set((e?.tags ?? []).filter((t) => t[0] === 'p' && /^[0-9a-f]{64}$/.test(t[1] ?? '')).map((t) => t[1]!))]
    setProfileLists({ pubkey: pk, at: Date.now(), follows: ps(newest(KIND.contacts)).filter((p) => p !== pk), mutes: ps(newest(KIND.muteList)) })
  })()
    .catch(() => {})
    .finally(() => {
      readingLists = null
    })
  return readingLists
}

/** Verified characters: what's cached, plus a check of the authors not checked yet. */
async function verifiedFor(authors: string[]): Promise<Map<string, VerifiedCharacter[]>> {
  const known = knownVerified()
  const fresh = await verifyAuthors(authors.filter((a) => !known.has(a))).catch(() => new Map<string, VerifiedCharacter[]>())
  for (const [k, v] of fresh) known.set(k, v)
  return known
}

/**
 * The Network → Receive order of the authors of `posts` on `world` (see {@link loadSharers},
 * `compareSharers`). Automatic receiving takes the first where players differ, as the tab shows.
 */
function sharerOrder(ctx: TrustContext, posts: Post[], world: string, scores: Map<string, number>): SharerOrder {
  const list = posts
    .filter((p) => same(p.share.world, world))
    .map((p) => ({ pk: p.event.pubkey, s: standing(ctx, p.event, world), p }))
    .filter((x) => x.s)
    .map(({ pk, s, p }): [string, Rankable] => [pk, { rank: s!.rank, score: scores.get(pk) ?? 0, guides: p.share.guide.length, lastAt: p.event.created_at * 1000 }])
    .sort((a, b) => compareSharers(a[1], b[1]))
  const at = new Map(list.map(([pk], i) => [pk, i]))
  return (pk) => at.get(pk) ?? list.length
}

type Rankable = { rank: number; score: number; guides: number; lastAt: number }
const FOLLOWED = 2
/**
 * The one order players are listed and preferred in: the ones you follow, then their standing with
 * players (`score`: votes on what they shared, and followers), then standing here, then most guide
 * answers, then the latest.
 */
const compareSharers = (a: Rankable, b: Rankable) =>
  Number(b.rank === FOLLOWED) - Number(a.rank === FOLLOWED) || b.score - a.score || b.rank - a.rank || b.guides - a.guides || b.lastAt - a.lastAt

/**
 * How much a player's follow or vote weighs: someone you follow 3, anyone else who counts
 * (verified, on your lists, or with proof of work) 1, the rest nothing. A web of trust, one step deep.
 */
const weightOf = (ctx: TrustContext, e: SignedEvent) => (ctx.followed.has(e.pubkey) ? 3 : standing(ctx, e, '') ? 1 : 0)

/** The newest of each author's events, by `key` (a newer reaction or list replaces the older). */
function newestBy(events: SignedEvent[], key: (e: SignedEvent) => string): SignedEvent[] {
  const m = new Map<string, SignedEvent>()
  for (const e of events) {
    const k = `${e.pubkey}|${key(e)}`
    if ((m.get(k)?.created_at ?? -1) < e.created_at) m.set(k, e)
  }
  return [...m.values()]
}

/**
 * Each of `pubkeys`' followers (public follow lists, `publishFollows`), weighted ({@link weightOf});
 * never the player themselves.
 */
async function followerCounts(ctx: TrustContext, pubkeys: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!pubkeys.length) return out
  const lists = await query({ kinds: [KIND.followSet], '#d': [FOLLOWS_D], '#p': pubkeys }).catch(() => [] as SignedEvent[])
  const want = new Set(pubkeys)
  for (const e of newestBy(lists, () => '')) {
    const w = weightOf(ctx, e)
    if (!w) continue
    for (const p of new Set(e.tags.filter((t) => t[0] === 'p').map((t) => t[1]!)))
      if (want.has(p) && p !== e.pubkey) out.set(p, (out.get(p) ?? 0) + w)
  }
  return out
}

const SHARED_KINDS = [String(KIND.day)]
const vote = (e: SignedEvent) => (e.content === '+' ? 1 : e.content === '-' ? -1 : 0)
const REPUTATION_DAYS = 30

/** Players' votes on `posts` (each a player's day: right / wrong, weighted; never the author's own), by post address. */
async function readVotes(ctx: TrustContext, posts: SignedEvent[]): Promise<Map<string, Votes>> {
  const out = new Map<string, Votes>()
  const addrs = [...new Set(posts.map((e) => addressOf(refOf(e))))]
  if (!addrs.length) return out
  const authorOf = new Map(posts.map((e) => [addressOf(refOf(e)), e.pubkey]))
  const reactions = await query({ kinds: [KIND.reaction], '#a': addrs }).catch(() => [] as SignedEvent[])
  for (const r of newestBy(reactions, (e) => e.tags.find((t) => t[0] === 'a')?.[1] ?? '')) {
    const a = r.tags.find((t) => t[0] === 'a')?.[1] ?? ''
    const w = weightOf(ctx, r)
    if (!w || !vote(r) || authorOf.get(a) === r.pubkey) continue
    const v = out.get(a) ?? { right: 0, wrong: 0 }
    if (vote(r) > 0) v.right += w
    else v.wrong += w
    out.set(a, v)
  }
  return out
}

/** How long players' followers and scores are kept before they're read again. */
const STANDING_MS = 10 * 60_000
const standings = new Map<string, { at: number; trust: string; followers: number; score: number }>()
const trustKey = (ctx: TrustContext) => `${[...ctx.followed].sort().join()}|${[...ctx.mutes].sort().join()}`

/**
 * Each of `pubkeys`' followers and standing with players (`score`: right minus wrong on the days they
 * shared in the last {@link REPUTATION_DAYS} days, plus their followers). Kept {@link STANDING_MS}:
 * it moves slowly, and Today reads the shared day every minute.
 */
async function standingOf(ctx: TrustContext, pubkeys: string[], nowMs: number): Promise<{ followers: Map<string, number>; scores: Map<string, number> }> {
  const trust = trustKey(ctx)
  const stale = [...new Set(pubkeys)].filter((pk) => {
    const hit = standings.get(pk)
    return !hit || hit.trust !== trust || nowMs - hit.at >= STANDING_MS
  })
  if (stale.length) {
    const followers = await followerCounts(ctx, stale)
    const scores = await reputation(ctx, stale, followers, nowMs)
    for (const pk of stale) standings.set(pk, { at: nowMs, trust, followers: followers.get(pk) ?? 0, score: scores.get(pk) ?? 0 })
  }
  const of = (k: 'followers' | 'score') => new Map(pubkeys.map((pk) => [pk, standings.get(pk)?.[k] ?? 0]))
  return { followers: of('followers'), scores: of('score') }
}

/** Each of `pubkeys`' score: their `followers`, plus right minus wrong on their days in the last {@link REPUTATION_DAYS} days. */
async function reputation(ctx: TrustContext, pubkeys: string[], followers: Map<string, number>, nowMs: number): Promise<Map<string, number>> {
  const out = new Map(followers)
  if (!pubkeys.length) return out
  const since = seconds(nowMs) - REPUTATION_DAYS * 86_400
  const reactions = await query({ kinds: [KIND.reaction], '#p': pubkeys, '#k': SHARED_KINDS, since }).catch(() => [] as SignedEvent[])
  const want = new Set(pubkeys)
  for (const r of newestBy(reactions, (e) => e.tags.find((t) => t[0] === 'a')?.[1] ?? e.tags.find((t) => t[0] === 'e')?.[1] ?? '')) {
    const p = r.tags.find((t) => t[0] === 'p')?.[1]
    const w = weightOf(ctx, r)
    if (!p || !want.has(p) || p === r.pubkey || !w) continue
    out.set(p, (out.get(p) ?? 0) + w * vote(r))
  }
  return out
}

/** How long a world's shared day is kept before it's read again: the engine and Today share one read. */
const DAY_MS = 50_000
/** Watched live, it's read again only this often (for votes and standing, which aren't watched). */
const LIVE_MS = 10 * 60_000
const dayCache = new Map<string, { at: number; trust: string; day: SharedWorldDay }>()
/** Today's posts per world (lowercase), each author's newest: what a live post is weighed in with. */
const postsByWorld = new Map<string, { day: string; posts: Map<string, Post> }>()
/** Worlds (lowercase) with a live subscription open, and how many watch each. */
const watched = new Map<string, number>()

/** What was shared today about each of `worlds`, from counted authors; read again only when older than {@link DAY_MS} (or `fresh`). */
export async function loadWorldDays(worlds: string[], nowMs = Date.now(), fresh = false): Promise<SharedWorldDay[]> {
  const names = [...new Set(worlds.map((w) => w.trim()).filter(Boolean))]
  if (!names.length) return []
  const day = serverDay(nowMs)
  const trust = trustKey(context(new Map()))
  const stale = names.filter((w) => {
    const hit = dayCache.get(low(w))
    return fresh || !hit || hit.trust !== trust || hit.day.day !== day || nowMs - hit.at >= (watched.has(low(w)) ? LIVE_MS : DAY_MS)
  })
  if (stale.length) {
    await refreshProfileLists()
    const posts = await readPosts(worldDayFilter(stale, nowMs), nowMs, lastServerSaveMs(nowMs))
    forget()
    keep(posts, day)
    await weigh(stale, nowMs)
  }
  return names.map((w) => dayCache.get(low(w))!.day)
}

/** Adds day posts to today's, each author's newest kept; deleted ones are passed over. */
function keep(posts: Post[], day: string): void {
  for (const p of posts) {
    if (p.share.day !== day || deleted(p)) continue
    const w = low(p.share.world)
    let at = postsByWorld.get(w)
    if (!at || at.day !== day) postsByWorld.set(w, (at = { day, posts: new Map() }))
    const had = at.posts.get(p.event.pubkey)
    if (!had || had.event.created_at < p.event.created_at) at.posts.set(p.event.pubkey, p)
  }
}

/** Drops kept posts their author deleted since; returns the worlds that lost one. */
function forget(): Set<string> {
  const worlds = new Set<string>()
  for (const [w, at] of postsByWorld)
    for (const [pk, p] of at.posts)
      if (deleted(p)) {
        at.posts.delete(pk)
        worlds.add(w)
      }
  return worlds
}

/** Weighs today's posts on `names` (trust, standing) into what each world shows, and caches it. */
async function weigh(names: string[], nowMs: number): Promise<SharedWorldDay[]> {
  const day = serverDay(nowMs)
  const trust = trustKey(context(new Map()))
  const posts = names.flatMap((w) => {
    const at = postsByWorld.get(low(w))
    return at?.day === day ? [...at.posts.values()] : []
  })
  const ctx = context(await verifiedFor(posts.map((p) => p.event.pubkey)))
  const { scores } = await standingOf(ctx, posts.map((p) => p.event.pubkey), nowMs)
  const since = lastServerSaveMs(nowMs)
  return names.map((world) => {
    const mine = posts.filter((p) => same(p.share.world, world))
    const order = sharerOrder(ctx, mine, world, scores)
    const guide = mine.flatMap(({ event, share }) => share.guide.filter((g) => Date.parse(g.at) >= since).map((report) => ({ event, report })))
    const mwc = mine.flatMap(({ event, share }) => share.miniWorldChanges.map((m) => ({ event, fact: { ...m, shared: true as const } })))
    const raids = mine.flatMap(({ event, share }) => raidGroups(share.raidAnnouncements).map((stages) => ({ event, fact: stages.map((r) => ({ ...r, shared: true as const })) })))
    const out: SharedWorldDay = { world, day, guide: pickGuide(ctx, world, guide, order), ...pickFacts(ctx, mwc, raids, order), events: pickEvents(ctx, mine, order) }
    dayCache.set(low(world), { at: nowMs, trust, day: out })
    return out
  })
}

/** How long a burst of live posts is gathered before they're weighed in (players post as they poll). */
const LIVE_SETTLE_MS = 1_500

/**
 * Keeps a relay subscription open for today's posts on `worlds`: each new post is weighed in
 * (after {@link LIVE_SETTLE_MS}) and `onChange` hears the worlds' new days. A new server day opens
 * a new subscription; with every relay gone, `onDown` (reads fall back to every {@link DAY_MS}).
 * Returns the closer.
 */
export function watchWorlds(worlds: string[], onChange: (days: SharedWorldDay[]) => void, onDown: () => void): () => void {
  const names = [...new Set(worlds.map((w) => w.trim()).filter(Boolean))]
  if (!names.length) return () => {}
  let open = true
  let day = ''
  let close = () => {}
  let current = 0
  let settle: ReturnType<typeof setTimeout> | undefined
  const changed = new Set<string>()
  const mark = (on: boolean) => {
    for (const w of names) {
      const n = (watched.get(low(w)) ?? 0) + (on ? 1 : -1)
      if (n > 0) watched.set(low(w), n)
      else watched.delete(low(w))
    }
  }
  const weighChanged = () => {
    const list = names.filter((w) => changed.has(low(w)))
    changed.clear()
    if (open && list.length) void weigh(list, Date.now()).then((d) => open && onChange(d), () => {})
  }
  const subscribe = () => {
    const me = ++current
    const nowMs = Date.now()
    day = serverDay(nowMs)
    const since = lastServerSaveMs(nowMs)
    const soon = () => {
      clearTimeout(settle)
      settle = setTimeout(weighChanged, LIVE_SETTLE_MS)
    }
    // From server save: what was posted before the subscription opened comes too, so nothing falls between.
    const closePosts = listen(
      { ...worldDayFilter(names, nowMs), since: seconds(since) },
      (event) => {
        const nowMs = Date.now()
        const post = postsOf([event], nowMs)[0]
        if (!post || !names.some((w) => same(w, post.share.world)) || deleted(post)) return
        keep([post], serverDay(nowMs))
        changed.add(low(post.share.world))
        soon()
      },
      () => {
        // Closed by us (a new day's subscription replaced it, or the watch ended): nothing to say.
        if (!open || me !== current) return
        open = false
        mark(false)
        onDown()
      },
    )
    // A player taking their post back: it leaves the worlds it was on. A dropped subscription is
    // told by the posts' one; until the next, a deletion shows at the next full read.
    const closeDeletions = listen(
      deletionFilter(since),
      (event) => {
        if (!noteDeletions([event])) return
        const lost = [...forget()].filter((w) => names.some((n) => low(n) === w))
        if (!lost.length) return
        lost.forEach((w) => changed.add(w))
        soon()
      },
      () => {},
    )
    close = () => {
      closePosts()
      closeDeletions()
    }
  }
  mark(true)
  subscribe()
  // At server save, the day's filter changes.
  const rollover = setInterval(() => {
    if (open && serverDay(Date.now()) !== day) {
      const old = close
      subscribe()
      old()
    }
  }, 60_000)
  return () => {
    if (open) mark(false)
    open = false
    clearInterval(rollover)
    clearTimeout(settle)
    close()
  }
}

const raidGroups = (stages: RaidAnnouncementNotification[]) => {
  const by = new Map<string, RaidAnnouncementNotification[]>()
  for (const r of stages) by.set(String(r.raidId), [...(by.get(String(r.raidId)) ?? []), r])
  return [...by.values()]
}

/** Each event once (the first player in the list's copy), stamped. Events aren't per world, so it's checked without one. */
function pickEvents(ctx: TrustContext, posts: Post[], order: SharerOrder): EventNotification[] {
  const out = new Map<string, EventNotification>()
  for (const { event, share } of [...posts].sort((a, b) => order(a.event.pubkey) - order(b.event.pubkey))) {
    const s = standing(ctx, event, share.world)
    if (!s) continue
    for (const e of share.events) if (!out.has(eventKey(e))) out.set(eventKey(e), { ...e, shared: true, sharedBy: stampOf(s.author) })
  }
  return [...out.values()]
}

const ONE_DAY_MS = 86_400_000

/** The server days `from`..`to` (YYYY-MM-DD), each. */
function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`) && out.length < 62; t += ONE_DAY_MS) {
    const d = new Date(t)
    out.push(ymd({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }))
  }
  return out
}

/** Events players on `world` shared for the server days `from`..`to` (YYYY-MM-DD), from counted authors, one per day and title. */
export async function loadEvents(world: string, from: string, to: string): Promise<{ day: string; event: EventNotification }[]> {
  const w = world.trim()
  const days = daysBetween(from, to)
  if (!w || !days.length) return []
  const nowMs = Date.now()
  // Deletions sent from a day before the first day, as a margin.
  const posts = await readPosts(worldDayFilter([w], nowMs, days), nowMs, Date.parse(`${days[0]}T00:00:00Z`) - ONE_DAY_MS)
  const ctx = context(await verifiedFor(posts.map((p) => p.event.pubkey)))
  const out = new Map<string, { day: string; event: EventNotification; rank: number }>()
  for (const { event, share } of posts) {
    const s = standing(ctx, event, share.world)
    if (!s || share.day < from || share.day > to) continue
    for (const e of share.events) {
      const k = `${share.day}|${eventKey(e)}`
      if ((out.get(k)?.rank ?? -1) < s.rank) out.set(k, { day: share.day, event: { ...e, shared: true, sharedBy: stampOf(s.author) }, rank: s.rank })
    }
  }
  return [...out.values()].map(({ rank: _, ...x }) => x)
}

/** One player who shared something about a world today: who, how they count, and their day. */
export type Sharer = {
  /** Who, with their day's post (to vote on). */
  from: SharedStamp
  /** How they count (`trust.ts`): 2 followed, 1 verified, 0 proof of work. */
  rank: number
  followed: boolean
  /** How many players follow them (weighted: someone you follow counts 3). */
  followers: number
  /** Their standing with players: votes on their days, and followers (weighted). */
  score: number
  /** Players' votes on this day of theirs. */
  votes: Votes
  /** When they last posted it (ms). */
  lastAt: number
  guide: GuideReport[]
  miniWorldChanges: MiniWorldChangeNotification[]
  raidAnnouncements: RaidAnnouncementNotification[]
  events: EventNotification[]
}

/**
 * Who shared their day on `world` today, one entry per counted player, best standing first:
 * Network → Receive picks from players, not items.
 */
export async function loadSharers(world: string, nowMs = Date.now()): Promise<Sharer[]> {
  const w = world.trim()
  if (!w) return []
  const day = serverDay(nowMs)
  await refreshProfileLists()
  const posts = (await readPosts(worldDayFilter([w], nowMs), nowMs, lastServerSaveMs(nowMs))).filter((p) => p.share.day === day && same(p.share.world, w))
  const ctx = context(await verifiedFor(posts.map((p) => p.event.pubkey)))
  const pubkeys = [...new Set(posts.map((p) => p.event.pubkey))]
  const [votes, { followers, scores }] = await Promise.all([readVotes(ctx, posts.map((p) => p.event)), standingOf(ctx, pubkeys, nowMs)])
  const since = lastServerSaveMs(nowMs)
  const out: Sharer[] = []
  for (const { event, share } of posts) {
    const s = standing(ctx, event, w)
    if (!s) continue
    const from = stampOf(s.author)
    const x: Sharer = {
      from,
      rank: s.rank,
      followed: s.author.followed,
      followers: followers.get(event.pubkey) ?? 0,
      score: scores.get(event.pubkey) ?? 0,
      votes: votes.get(addressOf(refOf(event))) ?? { right: 0, wrong: 0 },
      lastAt: event.created_at * 1000,
      guide: share.guide.filter((g) => Date.parse(g.at) >= since).sort((a, b) => a.change.localeCompare(b.change)),
      miniWorldChanges: share.miniWorldChanges.map((m) => ({ ...m, shared: true, sharedBy: from })),
      raidAnnouncements: share.raidAnnouncements.map((r) => ({ ...r, shared: true as const, sharedBy: from })),
      events: share.events.map((e) => ({ ...e, shared: true, sharedBy: from })),
    }
    if (x.guide.length + x.miniWorldChanges.length + x.raidAnnouncements.length + x.events.length > 0) out.push(x)
  }
  const r = (x: Sharer): Rankable => ({ rank: x.rank, score: x.score, guides: x.guide.length, lastAt: x.lastAt })
  return out.sort((a, b) => compareSharers(r(a), r(b)))
}
