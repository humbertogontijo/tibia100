import { expect, test } from 'bun:test'
import { nextPollMs } from './engine'

const at = '2026-12-10T12:00:00.000Z'
const t0 = Date.parse(at)
const MIN = 60_000

test('never polled: due now', () => {
  expect(nextPollMs({})).toBe(0)
})

test('a minute after the last, linked or not', () => {
  expect(nextPollMs({ lastPoll: { at, error: null } })).toBe(t0 + MIN)
})

test('failures back off, twice as long each time, up to 15 minutes', () => {
  const after = (failures: number) => nextPollMs({ lastPoll: { at, error: 'HTTP 404', failures } }) - t0
  expect([1, 2, 3, 4, 5, 6, 9].map(after)).toEqual([1, 2, 4, 8, 15, 15, 15].map((m) => m * MIN))
  // An error saved before failures were counted is one failure.
  expect(nextPollMs({ lastPoll: { at, error: 'down' } })).toBe(t0 + MIN)
})
