import { expect, test } from 'bun:test'
import { eventCatalog, eventPageKey } from './events'

const bewitched = {
  slug: 'bewitched',
  name: 'Bewitched',
  time: 'June 21st–25th (+10 days of rewards)',
  windows: [{ kind: 'fixed' as const, from: { month: 6, day: 21 }, to: { month: 6, day: 25 } }],
  rewardDays: 10,
}
const lightbearer = { slug: 'the_lightbearer', name: 'The Lightbearer', time: 'November 11th–15th', windows: [], rewardDays: null }

test('event page names: article, "Event" suffix, underscores', () => {
  expect(eventPageKey('The Lightbearer')).toBe('lightbearer')
  expect(eventPageKey('Lightbearer_Event')).toBe('lightbearer')
})

test('ties achievements and creatures by wiki links to the event page', () => {
  const [bew, light] = eventCatalog([bewitched, lightbearer], {
    achievement: [
      { key: '1', text: ['Throw one ingredient into the cauldron during the [[Bewitched]] event.', '[[Bewitched]]'] },
      { key: '2', text: [null, '[[World Quests]], [[Lightbearer Event]], [[Bewitched#Achievements|Bewitched]]'] },
      { key: '3', text: ['Kill 100 [[Rotworm]]s.', null] },
    ],
    bestiary: [{ key: 'rotworm', text: ['[[Green Claw Swamp]]'] }],
    bosstiary: [{ key: 'banelord', text: ['[[Green Claw Swamp]], on the [[Bewitched]] area.'] }],
  })
  expect(bew).toEqual({ ...{ key: 'bewitched', name: 'Bewitched', time: bewitched.time, windows: bewitched.windows }, rewardDays: 10, achievement: ['1', '2'], bosstiary: ['banelord'] })
  expect(light!.achievement).toEqual(['2'])
  expect(light!.bestiary).toBeUndefined()
})

test('adds extra ties (Draptor) without duplicates', () => {
  const [bew] = eventCatalog(
    [bewitched],
    { achievement: [{ key: '1', text: ['[[Bewitched]]'] }], bestiary: [], bosstiary: [] },
    { Bewitched: { achievement: ['1', '9'], bestiary: ['banebringer'] } },
  )
  expect(bew!.achievement).toEqual(['1', '9'])
  expect(bew!.bestiary).toEqual(['banebringer'])
})
