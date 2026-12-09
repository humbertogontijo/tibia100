import { expect, test } from 'bun:test'
import type { Catalog } from '../data/catalog'
import { newCharacter } from '../data/characters'
import { relatedEntries } from './observerLinks'

const catalog = {
  achievement: [
    { key: 'bewitcher', name: 'Bewitcher', description: 'You helped the witches.', spoiler: 'Reach 750 favour points during the Bewitched event.' },
    { key: 'other', name: 'Other Thing', description: 'Nothing to see.' },
  ],
  bestiary: [
    { key: 'rat', name: 'Rat', loc: ['Thais Sewers'] },
    { key: 'hero', name: 'Hero', loc: ['Hero Cave'] },
  ],
  bosstiary: [{ key: 'bane_lord', name: 'Bane Lord', loc: ['Green Claw Swamp', 'Bewitched'] }],
  quest: [],
  outfit: [],
  mount: [],
} as unknown as Catalog

const names = (r: { name: string }[]) => r.map((x) => x.name)

test('finds entries the event shows up in, bosses first', () => {
  expect(names(relatedEntries(catalog, { text: 'Bewitched Starts today', topic: 'Bewitched' }))).toEqual(['Bane Lord', 'Bewitcher'])
})

test('finds names a notification mentions, ignoring very short ones', () => {
  expect(names(relatedEntries(catalog, { text: 'Edron · Hero Cave', topic: null }))).toEqual(['Hero'])
  expect(names(relatedEntries(catalog, { text: 'Thais · Rat Cellar', topic: null }))).toEqual([])
})

test('leaves out what the character already has', () => {
  const c = { ...newCharacter({ name: 'X' }), achievement: ['bewitcher'] }
  expect(names(relatedEntries(catalog, { text: 'Bewitched', topic: 'Bewitched' }, c))).toEqual(['Bane Lord'])
})

test('a mini world change offers exactly its list, owned ones marked and listed last', async () => {
  const { testCatalog } = await import('../data/catalog.fixtures')
  const { activityOffers } = await import('./observerLinks')
  const cat = testCatalog({
    achievement: [{ key: '7', name: 'Chest Robber', description: '' }],
    bestiary: [
      { key: 'nomadblue', name: 'Nomad', loc: [] },
      // Met around the nomads, and its text even mentions them, but it isn't on the list.
      { key: 'hyaena', name: 'Hyaena', loc: ['Nomads'] },
    ],
    mwc: [{ key: 'nomads', name: 'Nomads', wiki: 'Nomads Mini World Change', messages: [], achievement: ['7'], bestiary: ['nomadblue'] }],
  })
  const c = { ...newCharacter({ name: 'X' }), bestiary: ['nomadblue'], steps: { bestiary: { nomadblue: 4 } } }
  const offers = activityOffers(cat, { kind: 'miniWorldChange', text: 'Nomads', topic: 'Nomads' }, c)
  expect(offers.map((o) => [o.name, o.owned])).toEqual([
    ['Chest Robber', false],
    ['Nomad', true],
  ])
  // One that isn't on our list offers nothing, rather than whatever its name happens to match.
  expect(activityOffers(cat, { kind: 'miniWorldChange', text: 'Hyaena', topic: 'Hyaena' }, c)).toEqual([])
})

test('a raid offers the creatures that raid there, the subarea first', async () => {
  const { testCatalog } = await import('../data/catalog.fixtures')
  const { activityOffers } = await import('./observerLinks')
  const cat = testCatalog({
    bestiary: [
      { key: 'skunk', name: 'Skunk', loc: ['Edron'], raid: ['Edron'] },
      { key: 'vampire', name: 'Vampire', loc: ['Vampire Crypts'] },
    ],
    bosstiary: [
      { key: 'arachir', name: 'Arachir the Ancient One', class: 'Nemesis', loc: ['Vampire Crypts'] },
      { key: 'gravelord', name: 'Gravelord Oshuran', class: 'Nemesis', loc: ['Vampire Crypts'], raid: ['Vampire Crypts'] },
      // Lives there but isn't a raid boss.
      { key: 'bane', name: 'Bane Lord', class: 'Bane', loc: ['Vampire Crypts'] },
    ],
  })
  const names = (area: string, subarea: string) =>
    activityOffers(cat, { kind: 'raid', text: [area, subarea].filter(Boolean).join(' · '), topic: null, area, subarea }).map((o) => o.name)
  expect(names('Edron', 'Vampire Crypts')).toEqual(['Arachir the Ancient One', 'Gravelord Oshuran'])
  // Subarea not revealed yet (or nothing raids there): the area.
  expect(names('Edron', '')).toEqual(['Skunk'])
  expect(names('Edron', 'Hero Cave')).toEqual(['Skunk'])
})
