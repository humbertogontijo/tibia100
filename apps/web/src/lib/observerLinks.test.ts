import { expect, test } from 'bun:test'
import type { Catalog } from '../data/catalog'
import { newCharacter } from '../data/characters'
import { raidBroadcasts, relatedEntries } from './observerLinks'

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

test('a raid offers the monsters that raid there, the subarea first', async () => {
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

test('a started raid offers exactly what its TibiaWiki raid brings, found by its first broadcast', async () => {
  const { testCatalog } = await import('../data/catalog.fixtures')
  const { activityOffers, raidOf } = await import('./observerLinks')
  const cat = testCatalog({
    event: [{ key: 'halloween', name: 'Halloween', time: '', windows: [{ kind: 'fixed', from: { month: 10, day: 31 }, to: { month: 11, day: 3 } }] }],
    bestiary: [
      { key: 'demon', name: 'Demon', loc: [] },
      { key: 'monk', name: 'Monk', loc: [] },
      { key: 'skunk', name: 'Skunk', loc: ['Edron'], raid: ['Edron'] },
    ],
    bosstiary: [{ key: 'orshabaal', name: 'Orshabaal', loc: [] }],
    raid: [
      {
        key: 'orsh',
        name: 'Orshabaal Raid near Edron',
        area: 'Edron',
        subarea: 'Edron Surroundings',
        messages: ["Orshabaal's minions are working on his return to the World. LEAVE Edron at once, mortals."],
        bosstiary: ['orshabaal'],
        bestiary: ['demon'],
      },
      { key: 'monks', name: 'Monks and Warlocks Raid', area: 'Edron', subarea: 'Edron Surroundings', messages: ['Some monks have gathered.'], bestiary: ['monk'] },
      // Halloween only (Oct 31 – Nov 3), and a past anniversary the catalog doesn't list.
      { key: 'pumpkin', name: 'The Mutated Pumpkin', area: 'Edron', messages: ['Pumpkins!'], event: { name: 'Halloween', key: 'halloween' }, bestiary: ['skunk'] },
      { key: 'anniv', name: 'Old Anniversary Raid', area: 'Edron', messages: ['Party!'], event: { name: "Tibia's 10th Anniversary" }, bestiary: ['skunk'] },
      // Unannounced: never a candidate.
      { key: 'skunks', name: 'Skunk Raid in Edron', area: 'Edron', bestiary: ['skunk'] },
    ],
  })
  const raid = { kind: 'raid' as const, text: '', topic: null, area: 'Edron', subarea: 'Edron Surroundings' }
  const names = (r: Parameters<typeof activityOffers>[1]) => activityOffers(cat, r).map((o) => o.name)
  // Observer's copy may differ in punctuation.
  const message = "Orshabaal's minions are working on his return to the World - LEAVE Edron at once, mortals!"
  expect(raidOf(cat, { ...raid, message })?.name).toBe('Orshabaal Raid near Edron')
  expect(names({ ...raid, message })).toEqual(['Orshabaal', 'Demon'])
  // Before it starts: every announced raid in the subarea, then the area.
  expect(names(raid)).toEqual(['Orshabaal', 'Demon', 'Monk'])
  // Nowhere the wiki lists a raid: the old guess from monster locations.
  expect(names({ ...raid, subarea: 'Hero Cave', area: 'Edron City' })).toEqual([])
  expect(raidOf(cat, { ...raid, message: 'Something else entirely is happening here.' })).toBeNull()
  const { possibleRaids } = await import('./observerLinks')
  expect(possibleRaids(cat, raid).map((r) => r.key)).toEqual(['orsh', 'monks'])
  // The area's raids: the Halloween one only on Halloween; the past anniversary never.
  const area = { ...raid, subarea: '' }
  expect(possibleRaids(cat, area, Date.parse('2026-12-09T22:00:00Z')).map((r) => r.key)).toEqual(['orsh', 'monks'])
  expect(possibleRaids(cat, area, Date.parse('2026-11-01T22:00:00Z')).map((r) => r.key)).toEqual(['orsh', 'monks', 'pumpkin'])
  expect(possibleRaids(cat, { ...raid, message })).toEqual([])
  // Before it starts, never named, even where the wiki lists one raid (it may be behind an update).
  cat.raid = cat.raid.filter((r) => r.key !== 'monks')
  expect(raidOf(cat, raid)).toBeNull()
})

test("a raid's broadcasts, without the wiki's timing lines", () => {
  expect(raidBroadcasts(['Dark energy.', '00:05:??', 'Witches invade!', '00:??', 'Last.'])).toEqual(['Dark energy.', 'Witches invade!', 'Last.'])
})
