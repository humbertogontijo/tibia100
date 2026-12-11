import { describe, expect, test } from 'bun:test'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { GUIDE_ANSWERS } from '@tibia100/shared/worldStatus'
import { newCharacter } from '../data/characters'
import { mergeDay, ownFacts } from '../nostr/publishing'
import { pickFacts, pickGuide, type TrustContext } from '../nostr/trust'
import { serverDay, worldDayFilter } from './day'
import { KIND, type ShareEvent, type SignedEvent } from './event'
import { characterCodec } from './kinds/character'
import { collectionCodec } from './kinds/collection'
import { dayCodec, type DayShare } from './kinds/day'
import { decodeBundle, encodeBundle, fragmentOf, linkFor, readLink } from './link'

// Links are absolute: the page's origin.
;(globalThis as { location?: unknown }).location ??= { origin: 'https://tibia100.test' }

// 2026-12-10, winter: server save at 09:00 UTC. Readings at 14:00, "now" at 15:00.
const NOW = Date.UTC(2026, 11, 10, 15, 0)
const READ = new Date(Date.UTC(2026, 11, 10, 14, 0)).toISOString()
const AWASH = GUIDE_ANSWERS.find((g) => g.change === 'Awash')!
const report = (says = AWASH.says[1]!, at = READ) => ({ change: 'Awash', at, says: [says] })

/** An empty day on Antica, today. */
const EMPTY: DayShare = { world: 'Antica', day: serverDay(NOW), guide: [], miniWorldChanges: [], raidAnnouncements: [], events: [] }

const signer = () => {
  const sk = generateSecretKey()
  return { pk: getPublicKey(sk), sign: (e: ShareEvent) => finalizeEvent({ ...e }, sk) as unknown as SignedEvent }
}

describe('the day filter', () => {
  test("today's filter asks for a world's day posts by their w tag", () => {
    const f = worldDayFilter(['Antica', 'Secura'], NOW)
    expect(f.kinds).toEqual([KIND.day])
    expect(f['#w']).toEqual([`antica:${serverDay(NOW)}`, `secura:${serverDay(NOW)}`])
  })
})

describe('links', () => {
  test('carry the day post unsigned, Dream Scar turn included', () => {
    const events = [dayCodec.toEvent({ ...EMPTY, guide: [report()], dreamScar: 3 }, NOW)]
    const back = decodeBundle(encodeBundle(events))!
    expect(back).toEqual(events)
    expect(dayCodec.fromEvent(back[0]!, NOW)).toMatchObject({ world: 'Antica', guide: [report()], dreamScar: 3 })
  })

  test('find their fragment in pasted text', () => {
    const link = linkFor([dayCodec.toEvent({ ...EMPTY, dreamScar: 1 }, NOW)])
    expect(link).toContain('/s#')
    expect(decodeBundle(fragmentOf(`  ${link.slice(0, 30)}\n${link.slice(30)} `))).not.toBeNull()
  })

  test('a character and a collection round-trip', () => {
    const c = newCharacter({ name: 'Knightly Bob', world: 'Antica', level: 300 })
    const got = characterCodec.fromEvent(decodeBundle(fragmentOf(linkFor([characterCodec.toEvent(c, NOW)])))![0]!, NOW)!
    expect(got.name).toBe('Knightly Bob')
    expect(got.world).toBe('Antica')
    expect(got.source.kind).toBe('shared')

    const coll = { id: 'c1', name: 'Hats', sections: [{ id: 's', name: 'All', items: [{ kind: 'outfit' as const, key: 'hat' }] }], updatedAt: READ }
    const back = collectionCodec.fromEvent(decodeBundle(encodeBundle([collectionCodec.toEvent(coll, NOW)]))![0]!, NOW)!
    expect(back.name).toBe('Hats')
    expect(back.sections[0]!.items).toEqual([{ kind: 'outfit', key: 'hat' }])
  })

  test('signed events keep their signature; a forged one is dropped', async () => {
    const me = signer()
    const good = me.sign(dayCodec.toEvent({ ...EMPTY, dreamScar: 2 }, NOW))
    const forged = { ...me.sign(dayCodec.toEvent({ ...EMPTY, dreamScar: 2 }, NOW)) }
    forged.content = forged.content.replace('"dreamScar":2', '"dreamScar":4')
    const read = (await readLink(encodeBundle([good, forged])))!
    expect(read).toHaveLength(1)
    expect(read[0]!.signed).toBe(true)
    expect(read[0]!.pubkey).toBe(me.pk)
    expect(read[0]!.id).toBe(good.id)
  })

  test('nonsense is not a link', async () => {
    expect(decodeBundle('not-a-link')).toBeNull()
    expect(await readLink('')).toBeNull()
  })
})

describe('trust', () => {
  const ctx = (over: Partial<TrustContext> = {}): TrustContext => ({
    followed: new Set(),
    mutes: new Set(),
    verifiedOn: () => null,
    pow: () => 16,
    ...over,
  })
  const answer = (who: ReturnType<typeof signer>, says: string) => {
    const r = report(says)
    return { event: who.sign(dayCodec.toEvent({ ...EMPTY, guide: [r] }, NOW)), report: r }
  }

  test('the answer most counted authors gave wins; each author once', () => {
    const [a, b, c] = [signer(), signer(), signer()]
    const list = [answer(a, AWASH.says[1]!), answer(a, AWASH.says[1]!), answer(b, AWASH.says[1]!), answer(c, AWASH.says[2]!)]
    const got = pickGuide(ctx(), 'Antica', list).Awash!
    expect(got.report.says).toEqual([AWASH.says[1]!])
    expect(got.authors).toHaveLength(2)
    expect(got.others).toBe(1)
  })

  test('a followed author outweighs a crowd; muted ones never count', () => {
    const [friend, x, y, troll] = [signer(), signer(), signer(), signer()]
    const list = [answer(friend, AWASH.says[3]!), answer(x, AWASH.says[1]!), answer(y, AWASH.says[1]!), answer(troll, AWASH.says[4]!)]
    const got = pickGuide(ctx({ followed: new Set([friend.pk]), mutes: new Set([troll.pk]) }), 'Antica', list).Awash!
    expect(got.report.says).toEqual([AWASH.says[3]!])
    expect(got.authors.map((a) => a.pubkey)).toEqual([friend.pk])
    expect(got.authors[0]!.followed).toBe(true)
    expect(got.others).toBe(2)
  })

  test('the first player in the list wins over a crowd; each author carries their day post to vote on', () => {
    const [a, b, c] = [signer(), signer(), signer()]
    const list = [answer(a, AWASH.says[1]!), answer(b, AWASH.says[1]!), answer(c, AWASH.says[2]!)]
    const first = (pk: string) => (pk === c.pk ? 0 : 1)
    const got = pickGuide(ctx(), 'Antica', list, first).Awash!
    expect(got.report.says).toEqual([AWASH.says[2]!])
    expect(got.authors[0]!.ref?.pubkey).toBe(c.pk)
  })

  test('strangers need proof of work, unless verified on the world', () => {
    const [lazy, known] = [signer(), signer()]
    const list = [answer(lazy, AWASH.says[1]!), answer(known, AWASH.says[2]!)]
    const got = pickGuide(ctx({ pow: () => 0, verifiedOn: (pk, w) => (pk === known.pk && w === 'Antica' ? 'Knightly Bob' : null) }), 'Antica', list).Awash!
    expect(got.report.says).toEqual([AWASH.says[2]!])
    expect(got.authors).toMatchObject([{ pubkey: known.pk, name: 'Knightly Bob', followed: false }])
    expect(got.others).toBe(0)
  })

  test("raid stages from different authors add up", () => {
    const [a, b] = [signer(), signer()]
    const stage = (category: string) => ({ raidId: 7, raidTypeId: 0, category, announcementDate: READ, startDate: READ, worldName: 'Antica', areaName: 'Thais', subareaName: null, ruleIds: [] })
    const ev = (who: ReturnType<typeof signer>, stages: ReturnType<typeof stage>[]) => ({ event: who.sign(dayCodec.toEvent({ ...EMPTY, raidAnnouncements: stages }, NOW)), fact: stages })
    const got = pickFacts(ctx(), [], [ev(a, [stage('areaRevealed')]), ev(b, [stage('areaRevealed'), stage('subareaRevealed')])])
    expect(got.raidAnnouncements.map((r) => r.category).sort()).toEqual(['areaRevealed', 'subareaRevealed'])
  })
})

describe("a player's day post", () => {
  const all = {
    miniWorldChanges: [
      { notificationId: 1, world: 'Antica', title: 'Bank robbery', body: 'In Thais', ruleIds: ['secret-rule'] },
      { notificationId: 2, world: 'Secura', title: 'Fury gates', body: '', ruleIds: [] },
      { notificationId: 3, world: 'Antica', title: 'Echoed', body: '', ruleIds: [], shared: true as const },
    ],
    raidAnnouncements: [
      { raidId: 9, category: 'areaRevealed', announcementDate: READ, startDate: READ, worldName: 'Antica', areaName: 'Thais', subareaName: null, ruleIds: ['r'] },
    ],
    events: [{ eventCategory: 'season', eventTitle: 'Rapid Respawn', eventSubtitle: 'Ends tomorrow' }],
  }

  test('only that world, never what others shared, never rules', () => {
    const day = mergeDay(EMPTY, { miniWorldChanges: ownFacts(all, 'Antica').miniWorldChanges })
    const e = dayCodec.toEvent(day, NOW)
    expect(e.content).not.toContain('secret-rule')
    expect(dayCodec.fromEvent(e, NOW)!.miniWorldChanges).toEqual([{ notificationId: 1, world: 'Antica', title: 'Bank robbery', body: 'In Thais', ruleIds: [] }])
  })

  test('everything of the day in one post, read back as it went', () => {
    const day = mergeDay(mergeDay(EMPTY, { guide: [report()] }), ownFacts(all, 'Antica'))
    const e = dayCodec.toEvent(day, NOW)
    expect(e.kind).toBe(KIND.day)
    expect(e.tags.find((t) => t[0] === 'd')![1]).toBe(`antica:${serverDay(NOW)}`)
    const back = dayCodec.fromEvent(e, NOW)!
    expect(back.guide).toEqual([report()])
    expect(back.raidAnnouncements[0]!.ruleIds).toEqual([])
    expect(back.events.map((x) => x.eventTitle)).toEqual(['Rapid Respawn'])
  })

  test('a newer reading of a change replaces the older; the same facts again change nothing', () => {
    const later = new Date(Date.UTC(2026, 11, 10, 14, 30)).toISOString()
    const once = mergeDay(EMPTY, { guide: [report(AWASH.says[1]!)], ...ownFacts(all, 'Antica') })
    const twice = mergeDay(once, ownFacts(all, 'Antica'))
    expect(dayCodec.toEvent(twice, NOW).content).toBe(dayCodec.toEvent(once, NOW).content)
    expect(mergeDay(once, { guide: [report(AWASH.says[2]!, later)] }).guide).toEqual([report(AWASH.says[2]!, later)])
  })

  test("what the game doesn't say, or another day's, or a moved post, doesn't count", () => {
    const e = dayCodec.toEvent(mergeDay(EMPTY, { guide: [report()] }), NOW)
    const forged = { ...e, content: JSON.stringify({ guide: [{ ...report(), says: ['Free gold at the Thais depot!'] }] }) }
    expect(dayCodec.fromEvent(forged, NOW)!.guide).toEqual([])
    const before = new Date(Date.UTC(2026, 11, 9, 20, 0)).toISOString()
    expect(dayCodec.toEvent(mergeDay(EMPTY, { guide: [report(AWASH.says[1]!, before)] }), NOW).content).not.toContain(before)
    const moved = { ...e, tags: e.tags.map((t) => (t[0] === 'world' ? ['world', 'Secura'] : t)) }
    expect(dayCodec.fromEvent(moved, NOW)).toBeNull()
  })
})
