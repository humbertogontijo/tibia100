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

test('outfits and mounts by link, by their achievement, and by linking one that belongs; quests by name', () => {
  const winter = { slug: 'winterlight_solstice', name: 'Winterlight Solstice', time: '', windows: [], rewardDays: null }
  const [w] = eventCatalog([winter], {
    achievement: [{ key: '480', text: ['[[Winterlight Solstice]]'] }],
    outfit: [
      { key: 'percht_raider', name: 'Percht Raider', text: ['[[Premium Account]], see [[Winterlight Solstice]]'] },
      { key: 'citizen', name: 'Citizen', text: ['Free.'] },
    ],
    mount: [
      { key: '1164', name: 'Bright Percht Sleigh', text: ['Deliver a [[Percht Skull]] to [[Frosty]].'], ach: '480' },
      { key: '1230', name: 'Bright Percht Sleigh Variant', text: ['Ask [[Frosty]] to upgrade a [[Bright Percht Sleigh]].'] },
      { key: '1233', name: 'Finished Bright Percht Sleigh', text: ['Ask [[Frosty]] to upgrade a [[Bright Percht Sleigh Variant]].'] },
      { key: '9', name: 'Other', text: ['Ask [[Frosty]].'] },
    ],
    quest: [
      { key: 'winterlight', name: 'Winterlight Solstice Event', text: [] },
      { key: 'other', name: 'Other Quest', text: [] },
    ],
  })
  expect(w!.outfit).toEqual(['percht_raider'])
  expect(w!.mount).toEqual(['1164', '1230', '1233'])
  expect(w!.quest).toEqual(['winterlight'])
})
