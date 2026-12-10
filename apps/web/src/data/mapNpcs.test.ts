import { describe, expect, test } from 'bun:test'
import type { MiniWorldChangeNotification } from '@tibia100/tibia-observer'
import { orientalTrader, serverWeekday, travelerSub, yasirSpots } from './mapNpcs'
import type { AreasFile, MapTraveler } from './areas'

/** "Carlin City" is the run of tiles (10..14, 10); "Edron" has no shape. Runs are [row, column, length]. */
const areasFile = {
  areas: [{ id: 1, name: 'Carlin', label: null }],
  subareas: [
    { id: 271, name: 'Carlin City', area: 1, label: [12, 10, 7], origin: [10, 10, 7], runs: [0, 0, 5] },
    { id: 455, name: 'Edron', area: 1, label: null, origin: null, runs: [] },
  ],
  npcs: [],
  travelers: [],
} as unknown as AreasFile

const mwc = (world: string, title: string, body: string): MiniWorldChangeNotification => ({ notificationId: 1, world, title, body, ruleIds: [] })
const yasir: MapTraveler = {
  name: 'Yasir',
  look: null,
  spots: [
    { at: [33102, 32884, 6], town: 'Ankrahmun' },
    { at: [32400, 31815, 6], town: 'Carlin' },
    { at: [32314, 32895, 6], town: 'Liberty Bay' },
  ],
}

describe('travelling NPCs', () => {
  test('the server day turns at server save (10:00 in Berlin)', () => {
    // Monday 2026-12-07: 09:00 Berlin (08:00 UTC) is still Sunday's server day; 11:00 is Monday's.
    expect(serverWeekday(Date.UTC(2026, 11, 7, 8))).toBe(0)
    expect(serverWeekday(Date.UTC(2026, 11, 7, 10))).toBe(1)
  })

  test('finds the Oriental Trader on a world', () => {
    const all = {
      miniWorldChanges: [
        mwc('Antica', 'Oriental Trader', 'Oriental ships sighted! A trader may currently be visiting Carlin, Ankrahmun or Liberty Bay.'),
        mwc('Secura', 'Fury Gates', 'The gates are open.'),
      ],
    }
    expect(orientalTrader(all, 'antica')).toHaveLength(1)
    expect(orientalTrader(all, 'Secura')).toHaveLength(0)
    expect(orientalTrader(all, '')).toHaveLength(1)
    expect(orientalTrader(null, 'Antica')).toHaveLength(0)
  })

  test('a traveler is in the subarea his spot lies in, else his town\'s', () => {
    expect(travelerSub(areasFile, { at: [12, 10, 7], town: 'Carlin' })).toBe(271)
    // Off every shape (as Yasir's Carlin spot is): the town's own subarea.
    expect(travelerSub(areasFile, { at: [40, 40, 6], town: 'Carlin' })).toBe(271)
    expect(travelerSub(areasFile, { at: [40, 40, 6], town: 'Edron' })).toBe(0)
  })

  test('Yasir is in every town unless the message names just one', () => {
    expect(yasirSpots(yasir, ['Visit Carlin, Ankrahmun, or Liberty Bay.'])).toHaveLength(3)
    expect(yasirSpots(yasir, ['Yasir is in Carlin today.']).map((s) => s.town)).toEqual(['Carlin'])
    expect(yasirSpots(yasir, ['Oriental ships sighted!'])).toHaveLength(3)
  })
})
