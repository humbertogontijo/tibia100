import { describe, expect, it } from 'bun:test'
import { observerCall, observerUrl, normalizeAppToken, ObserverHttpError, parseExploredAreas } from './client'
import { desktopItems, nextRaidStageMs, worldActivity } from './notifications'
import { normalizeUserSettings, ruleNameProblem } from './rules'
import type { AllNotifications } from './types'


describe('observerUrl', () => {
  it('fills path params and repeats array query params', () => {
    expect(observerUrl('/House/HousesOfTowns/{world}', { world: 'Mont Real' }, { towns: ['Thais', 'Venore'] })).toBe(
      'https://observer.tibia.com/api/v1.0/House/HousesOfTowns/Mont%20Real?towns=Thais&towns=Venore',
    )
  })
})

describe('observerCall', () => {
  it('sends the bearer and parses JSON', async () => {
    let seen: Request | null = null
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = new Request(url, init)
      return new Response('["Thais"]', { status: 200 })
    }) as unknown as typeof fetch
    const towns = await observerCall('houseTownsOfWorld', { bearerToken: 'abc', pathParams: { world: 'Bona' }, fetchImpl })
    expect(towns).toEqual(['Thais'])
    expect(seen!.headers.get('authorization')).toBe('Bearer abc')
    expect(seen!.url).toBe('https://observer.tibia.com/api/v1.0/House/TownsOfWorld/Bona')
  })

  it('throws ObserverHttpError with the status', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch
    const err = await observerCall('worlds', { bearerToken: 'x', fetchImpl }).catch((e) => e)
    expect(err).toBeInstanceOf(ObserverHttpError)
    expect((err as ObserverHttpError).unauthorized).toBe(true)
  })

  it('treats 403 as unauthorized too', async () => {
    const fetchImpl = (async () => new Response('forbidden', { status: 403 })) as unknown as typeof fetch
    const err = await observerCall('worlds', { bearerToken: 'x', fetchImpl }).catch((e) => e)
    expect(err).toBeInstanceOf(ObserverHttpError)
    expect((err as ObserverHttpError).status).toBe(403)
    expect((err as ObserverHttpError).unauthorized).toBe(true)
  })
})

describe('normalizeAppToken', () => {
  it('lowercases and validates', () => {
    expect(normalizeAppToken(' AB12C ')).toBe('ab12c')
    expect(() => normalizeAppToken('abc')).toThrow()
  })
})

describe('parseExploredAreas', () => {
  it('accepts bare id lists', () => {
    expect(parseExploredAreas([{ world: 'Bona', exploredAreas: [1, '2'] }])).toEqual([
      { world: 'Bona', exploredAreas: [{ areaId: 1, name: '1' }, { areaId: 2, name: '2' }] },
    ])
  })
})

const sample: Partial<AllNotifications> = {
  miniWorldChanges: [{ notificationId: 7, world: 'Bona', title: 'Fury Gates', body: 'Open in Thais', ruleIds: [] }],
  raidAnnouncements: [
    {
      raidId: 3,
      announcementDate: '2026-12-04T10:00:00Z',
      startDate: '2026-12-04T10:05:00Z',
      worldName: 'Bona',
      areaName: 'Thais',
      subareaName: '',
      ruleIds: [],
    },
  ],
  characterBazaarNotification: [
    { characterVocation: 'elderDruid', characterLevel: 400, auctionId: 99, minimumBid: 12000, auctionEnd: '2026-12-06T10:00:00Z' },
  ],
}

describe('desktopItems', () => {
  it('keys raids by stage so the start notifies again', () => {
    const before = desktopItems(sample, Date.parse('2026-12-04T10:01:00Z')).find((i) => i.category === 'raid')!
    const after = desktopItems(sample, Date.parse('2026-12-04T10:06:00Z')).find((i) => i.category === 'raid')!
    expect(before.key).not.toBe(after.key)
    expect(after.title).toBe('Raid started on Bona')
  })

  it('links bazaar auctions', () => {
    const b = desktopItems(sample).find((i) => i.category === 'bazaar')!
    expect(b.url).toContain('auctionid=99')
    expect(b.title).toBe('Auction: level 400 Elder Druid')
  })
})

describe('rules', () => {
  it('fills missing groups', () => {
    const s = normalizeUserSettings({ miniWorldChangeNotificationRules: [] } as never)
    expect(s.raidNotificationRules).toEqual([])
    expect(s.newsNotificationRule.cipsoftNews).toBe('none')
  })

  it('validates rule names with the server pattern', () => {
    const limits = { ruleNameValidationParameters: { maxLength: 10, validationRegex: "^['a-zA-Z0-9\\s-]*$" } } as never
    expect(ruleNameProblem('Raids Bona', limits)).toBeNull()
    expect(ruleNameProblem('Raids: Bona', limits)).not.toBeNull()
    expect(ruleNameProblem('Much too long name', limits)).toBe('At most 10 characters.')
  })
})

describe('worldActivity', () => {
  const all = {
    miniWorldChanges: [
      { notificationId: 1, world: 'Antica', title: 'Orc Fortress', body: 'Orcs moved in.', ruleIds: [] },
      { notificationId: 2, world: 'Bona', title: 'Other', body: '', ruleIds: [] },
    ],
    raidAnnouncements: [
      { raidId: 7, announcementDate: '', startDate: '2026-12-04T12:00:00Z', worldName: 'antica', areaName: 'Edron', subareaName: 'Hero Cave', ruleIds: [] },
    ],
    events: [
      { eventCategory: 'worldEvent', eventTitle: 'Bewitched', eventSubtitle: 'Starts today' },
      { eventCategory: 'worldEvent', eventTitle: 'Bewitched', eventSubtitle: 'Starts today' },
    ],
  } as unknown as AllNotifications

  it('keeps what happens on the world plus events, once each', () => {
    const items = worldActivity(all, 'Antica', Date.parse('2026-12-04T11:00:00Z'))
    expect(items.map((i) => i.kind)).toEqual(['miniWorldChange', 'raid', 'event'])
    expect(items[0]).toMatchObject({ topic: 'Orc Fortress', text: 'Orc Fortress Orcs moved in.' })
    expect(items[1]).toMatchObject({ title: 'Raid announced', detail: 'Edron · Hero Cave', startsAt: '2026-12-04T12:00:00.000Z' })
    expect(items[2]).toMatchObject({ topic: 'Bewitched' })
  })

  it('says a raid started once its start time passed, and ended an hour later', () => {
    expect(worldActivity(all, 'Antica', Date.parse('2026-12-04T12:30:00Z'))[1]).toMatchObject({ title: 'Raid started', startsAt: null, ended: false })
    expect(worldActivity(all, 'Antica', Date.parse('2026-12-04T13:30:00Z'))[1]).toMatchObject({ ended: true })
  })

  it('says when a raid was first announced: its earliest stage', () => {
    const stage = (announcementDate: string) => ({ raidId: 'r2', announcementDate, startDate: '2026-12-04T12:00:00Z', worldName: 'Antica', areaName: 'Edron', subareaName: null, ruleIds: [] })
    const raids = (dates: string[]) =>
      worldActivity({ raidAnnouncements: dates.map(stage) } as unknown as AllNotifications, 'Antica', Date.parse('2026-12-04T11:30:00Z'))
    expect(raids(['2026-12-04T11:45:00Z', '2026-12-04T11:00:00Z'])[0].announced).toBe('2026-12-04T11:00:00.000Z')
    expect(raids([''])[0].announced).toBeUndefined()
  })

  it('says which stage a raid is at, and when its area and subarea showed', () => {
    const stage = (category: string, announcementDate: string, subareaName: string | null) => ({ raidId: 'r3', category, announcementDate, startDate: '2026-12-04T12:00:00Z', worldName: 'Antica', areaName: 'Edron', subareaName, ruleIds: [] })
    const area = stage('areaRevealed', '2026-12-04T11:00:00Z', null)
    const sub = stage('subareaRevealed', '2026-12-04T11:45:00Z', 'Hero Cave')
    const at = (list: unknown[], iso: string) => worldActivity({ raidAnnouncements: list } as unknown as AllNotifications, 'Antica', Date.parse(iso))[0]!
    expect(at([area], '2026-12-04T11:10:00Z').stage).toBe('area')
    expect(at([area, sub], '2026-12-04T11:50:00Z')).toMatchObject({ stage: 'subarea', revealed: { area: '2026-12-04T11:00:00.000Z', subarea: '2026-12-04T11:45:00.000Z' } })
    expect(at([area, sub], '2026-12-04T12:10:00Z').stage).toBe('started')
    expect(at([area, sub], '2026-12-04T13:10:00Z').stage).toBe('over')
  })

  it('makes one activity of a raid\'s stages, with its start message', () => {
    const stage = (category: string, subareaName: string | null, raidTypeId = 0, startMessage?: string) => ({
      raidId: 'r1',
      raidTypeId,
      category,
      announcementDate: '',
      startDate: '2026-12-04T12:00:00Z',
      worldName: 'Antica',
      areaName: 'Edron',
      subareaName,
      ruleIds: [],
      ...(startMessage ? { startMessage } : {}),
    })
    const raids = worldActivity(
      {
        raidAnnouncements: [
          stage('areaRevealed', null),
          stage('subareaRevealed', 'Edron Surroundings'),
          stage('raidStarted', 'Edron Surroundings', 104, "Orshabaal's minions are working on his return"),
        ],
      } as unknown as AllNotifications,
      'Antica',
      Date.parse('2026-12-04T12:10:00Z'),
    )
    expect(raids).toHaveLength(1)
    expect(raids[0]).toMatchObject({
      key: 'raid:r1',
      area: 'Edron',
      subarea: 'Edron Surroundings',
      detail: 'Edron · Edron Surroundings',
      message: "Orshabaal's minions are working on his return",
    })
  })
})

describe('nextRaidStageMs', () => {
  const raid = (raidId: string, category: string, subareaName: string | null, startDate = '2026-12-10T14:40:27Z') =>
    ({ raidId, category, announcementDate: '', startDate, worldName: 'Antica', areaName: 'Venore', subareaName, ruleIds: [] })
  const all = (...r: unknown[]) => ({ raidAnnouncements: r }) as unknown as AllNotifications
  const at = (iso: string) => Date.parse(iso)

  it('is the subarea, 15 minutes before the start, then the start', () => {
    expect(nextRaidStageMs(all(raid('1', 'areaRevealed', null)), at('2026-12-10T13:41:00Z'))).toBe(at('2026-12-10T14:25:27Z'))
    expect(nextRaidStageMs(all(raid('1', 'subareaRevealed', 'Swamp')), at('2026-12-10T14:26:00Z'))).toBe(at('2026-12-10T14:40:27Z'))
  })

  it('takes the soonest raid, and none once they started', () => {
    const r = all(raid('1', 'areaRevealed', null), raid('2', 'subareaRevealed', 'Ghostlands', '2026-12-10T14:08:00Z'))
    expect(nextRaidStageMs(r, at('2026-12-10T14:00:00Z'))).toBe(at('2026-12-10T14:08:00Z'))
    expect(nextRaidStageMs(all(raid('1', 'raidStarted', 'Swamp')), at('2026-12-10T14:41:00Z'))).toBeNull()
  })
})
