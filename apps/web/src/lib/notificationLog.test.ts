import { expect, test } from 'bun:test'
import { addEntries, markRead, refreshEntries, unreadCount, type NotificationEntry } from './notificationLog'

const entry = (key: string, at: number, extra: Partial<NotificationEntry> = {}): NotificationEntry => ({
  key,
  kind: 'raid',
  at,
  world: 'Antica',
  raidId: key,
  characters: ['c1'],
  read: false,
  ...extra,
})

test('new raids go first; one already logged keeps its entry', () => {
  const log = addEntries([], [entry('a', 1000)], 1000)
  const next = addEntries(log, [entry('a', 5000, { area: 'Thais' }), entry('b', 5000)], 5000)
  expect(next.map((e) => e.key)).toEqual(['b', 'a'])
  expect(next[1]).toBe(log[0])
})

test('old entries are dropped', () => {
  const day = 24 * 3600_000
  const log = addEntries([entry('old', 0)], [entry('new', 4 * day)], 4 * day)
  expect(log.map((e) => e.key)).toEqual(['new'])
})

test('details fill in as Observer reveals more, and stay once it stops saying', () => {
  const log = [entry('a', 1, { area: 'Venore' })]
  const revealed = refreshEntries(log, new Map([['a', { area: 'Venore', subarea: 'Swamp', name: 'Swamp Trolls' }]]))
  expect(revealed[0]).toMatchObject({ area: 'Venore', subarea: 'Swamp', name: 'Swamp Trolls' })
  expect(refreshEntries(revealed, new Map([['a', { area: 'Venore' }]]))).toBe(revealed)
  expect(refreshEntries(revealed, new Map())).toBe(revealed)
})

test('marking read: some or all, unchanged when nothing to mark', () => {
  const log = [entry('a', 2), entry('b', 1)]
  const one = markRead(log, ['a'])
  expect(unreadCount(one)).toBe(1)
  expect(markRead(one, ['a'])).toBe(one)
  expect(unreadCount(markRead(one))).toBe(0)
})
