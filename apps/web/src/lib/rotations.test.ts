import { describe, expect, test } from 'bun:test'
import { dreamScarBoss, dreamScarOffset, dromeRotation } from './rotations'

// Thursday, December 10, 2026: server save was 09:00 UTC (10:00 CET).
const AFTER_SAVE = Date.parse('2026-12-10T13:50:00Z')
const BEFORE_SAVE = Date.parse('2026-12-10T08:30:00Z')

describe('dreamScarBoss', () => {
  // What TibiaWiki's Boss of the Day page showed that day.
  test('matches the wiki on most worlds and on worlds with an offset', () => {
    expect(dreamScarBoss('', AFTER_SAVE).boss).toBe('Izcandar the Banished')
    expect(dreamScarBoss('Antica', AFTER_SAVE).boss).toBe('Plagueroot')
    expect(dreamScarBoss('Astera', AFTER_SAVE).boss).toBe('Alptramun')
    expect(dreamScarBoss('Bona', AFTER_SAVE).boss).toBe('Malofur Mangrinder')
  })

  test('turns over at server save, not at midnight', () => {
    expect(dreamScarBoss('', BEFORE_SAVE).boss).toBe('Alptramun')
    expect(dreamScarBoss('', BEFORE_SAVE).nextMs).toBe(Date.parse('2026-12-10T09:00:00Z'))
    expect(dreamScarBoss('', AFTER_SAVE).nextMs).toBe(Date.parse('2026-12-11T09:00:00Z'))
  })

  test('says when the world offset is a guess', () => {
    expect(dreamScarBoss('Antica', AFTER_SAVE).source).toBe('wiki')
    expect(dreamScarBoss('Aethera', AFTER_SAVE).source).toBe('guess')
    expect(dreamScarBoss('Newworld', AFTER_SAVE).source).toBe('guess')
    expect(dreamScarBoss('', AFTER_SAVE).source).toBe('wiki')
  })

  test('a boss the player saw sets the world turn from then on', () => {
    const offset = dreamScarOffset('Maxxenius', AFTER_SAVE)
    const today = dreamScarBoss('Deslumbra', AFTER_SAVE, offset)
    expect(today).toMatchObject({ boss: 'Maxxenius', source: 'player' })
    // The next day the rotation carries on from there.
    expect(dreamScarBoss('Deslumbra', today.nextMs, offset).boss).toBe('Alptramun')
    // It wins over the wiki's offset too.
    expect(dreamScarBoss('Antica', AFTER_SAVE, dreamScarOffset('Plagueroot', AFTER_SAVE)).boss).toBe('Plagueroot')
  })
})

describe('dromeRotation', () => {
  test('the first rotation started at server save on July 14, 2021 (CEST)', () => {
    const r = dromeRotation(Date.parse('2021-07-14T08:00:00Z'))
    expect(r.number).toBe(1)
    expect(r.startMs).toBe(Date.parse('2021-07-14T08:00:00Z'))
    expect(r.endMs).toBe(Date.parse('2021-07-28T08:00:00Z'))
  })

  test('runs two weeks, Wednesday to Wednesday', () => {
    const r = dromeRotation(AFTER_SAVE)
    expect(r.number).toBe(142)
    expect(r.startMs).toBe(Date.parse('2026-12-09T09:00:00Z'))
    expect(r.endMs).toBe(Date.parse('2026-12-23T09:00:00Z'))
    expect(new Date(r.endMs).getUTCDay()).toBe(3)
  })

  test('the day it ends belongs to the old rotation until server save', () => {
    expect(dromeRotation(Date.parse('2026-12-23T08:59:00Z')).number).toBe(142)
    expect(dromeRotation(Date.parse('2026-12-23T09:00:00Z')).number).toBe(143)
  })
})
