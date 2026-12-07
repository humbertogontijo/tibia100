import { describe, expect, test } from 'bun:test'
import { auctionStartDay, countSince, fillVersionsById, versionDates, versionLine } from './releases.ts'

const UPDATES = [
  { version: '15.30.a30dad', date: '2026-07-13', name: 'Summer Update 2026' },
  { version: '15.30.004fb1', date: '2026-07-14' },
  { version: '15.32.fc9100', date: '2026-08-04' },
  { version: '15.40.bc14e9', date: '2026-11-30' },
]

describe('versionLine', () => {
  test('keeps major.minor', () => {
    expect(versionLine('15.40.bc14e9')).toBe('15.40')
    expect(versionLine('13.30.14423')).toBe('13.30')
    expect(versionLine('7.8')).toBe('7.8')
    expect(versionLine('unknown')).toBeNull()
  })
})

describe('versionDates', () => {
  const dayOf = versionDates(UPDATES)
  test('a listed build: its own day', () => {
    expect(dayOf('15.32.fc9100')).toBe('2026-08-04')
    expect(dayOf('15.30.004fb1')).toBe('2026-07-14')
  })
  test('an unlisted build or a bare version line: the line’s first day', () => {
    expect(dayOf('15.40.ba705a')).toBe('2026-11-30')
    expect(dayOf('15.30')).toBe('2026-07-13')
  })
  test('an update name, as titles give it (with the wiki’s stray prefix or “?”)', () => {
    expect(dayOf('Summer Update 2026')).toBe('2026-07-13')
    expect(dayOf('Summer Update 2026 ?')).toBe('2026-07-13')
    expect(dayOf('Updates/15.32.fc9100')).toBe('2026-08-04')
    expect(dayOf('Rotrender Update')).toBeNull()
  })
  test('unknown versions and blanks: null', () => {
    expect(dayOf('15.50.abcdef')).toBeNull()
    expect(dayOf(null)).toBeNull()
    expect(dayOf('  ')).toBeNull()
  })
})

describe('fillVersionsById', () => {
  test('an undated entry takes the version of the nearest lower id', () => {
    expect(
      fillVersionsById([
        { id: 30, version: '15.40' },
        { id: 10, version: '15.30' },
        { id: 20, version: null },
        { id: 5, version: null },
        { id: null, version: null },
        { id: 25, version: '' },
      ]),
    ).toEqual(['15.40', '15.30', '15.30', null, null, '15.30'])
  })
})

describe('auctionStartDay', () => {
  test('the auction start when known, else its end', () => {
    expect(auctionStartDay({ auction_end_date: '2026-12-03', details: { auction_start: '2026-11-29T10:00:00+00:00' } as never })).toBe('2026-11-29')
    expect(auctionStartDay({ auction_end_date: '2026-12-03' })).toBe('2026-12-03')
  })
})

describe('countSince', () => {
  const since = countSince(new Map([['2026-07-01', 5], ['2026-07-13', 3], ['2026-12-01', 2]]))
  test('counts days on or after the given one', () => {
    expect(since('2026-06-01')).toBe(10)
    expect(since('2026-07-01')).toBe(10)
    expect(since('2026-07-02')).toBe(5)
    expect(since('2026-07-13')).toBe(5)
    expect(since('2026-11-30')).toBe(2)
    expect(since('2027-01-01')).toBe(0)
  })
})
