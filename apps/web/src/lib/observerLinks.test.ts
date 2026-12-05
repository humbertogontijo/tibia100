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
