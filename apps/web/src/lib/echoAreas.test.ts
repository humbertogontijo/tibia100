import { expect, test } from 'bun:test'
import type { AreasFile, MapSubarea } from '@tibia100/shared/siteData'
import { testCatalog } from '../data/catalog.fixtures'
import { newCharacter } from '../data/characters'
import { echoAreas, echoDensity } from './echoAreas'

const sub = (id: number, name: string, creatures: [string, number][], size: MapSubarea['size'] = null): MapSubarea => ({
  id,
  name,
  area: 1,
  label: null,
  origin: size?.basis === 'mask' ? [32000, 32000, 7] : null,
  runs: [],
  size,
  creatures,
})
const areas = {
  areas: [{ id: 1, name: 'Edron', label: null, subareas: [1, 2, 3] }],
  // Lair: 100 tiles from its mask; Cave: nothing places it, so no size; Plains: nothing with a Warden.
  // Count 0: only TibiaWiki's locations put the creature there.
  subareas: [
    sub(1, 'Edron Dragon Lair', [['dragon', 12], ['dragon-lord', 0]], { tiles: 100, basis: 'mask' }),
    sub(2, 'Edron Hero Cave', [['hero', 0]]),
    sub(3, 'Plains', [['rat-rare', 3]], { tiles: 10, basis: 'official' }),
  ],
} as unknown as AreasFile

const catalog = testCatalog({
  bestiary: [
    { key: 'dragon', name: 'Dragon', difficulty: 'Medium', steps: [] },
    { key: 'dragon-lord', name: 'Dragon Lord', difficulty: 'Hard', steps: [] },
    { key: 'hero', name: 'Hero', difficulty: 'Hard', steps: [] },
    { key: 'rat-rare', name: 'Rare Rat', difficulty: 'Medium', steps: [], noEcho: true },
  ],
})

test("subareas list their creatures that can have a Warden, wiki-only ones flagged", () => {
  const c = newCharacter({ name: 'X', echo: ['dragon'], bestiary: ['dragon-lord'], steps: { bestiary: { 'dragon-lord': 4 } } })
  const list = echoAreas(catalog, areas, c)
  expect(list.map((a) => a.sub.name)).toEqual(['Edron Dragon Lair', 'Edron Hero Cave'])
  const lair = list[0]!
  expect(lair).toMatchObject({ tiles: 100, basis: 'mask' })
  expect(lair.creatures.map((x) => [x.entry.key, x.points, x.have, x.ready])).toEqual([
    ['dragon-lord', 15, false, true],
    ['dragon', 10, true, false],
  ])
  expect(lair.creatures.map((x) => x.wikiOnly)).toEqual([true, false])
  expect(lair).toMatchObject({ missingPoints: 15, missing: 1, readyPoints: 15 })
  expect(echoDensity(lair)).toBe(150)
  expect(list[1]).toMatchObject({ tiles: null, basis: null, missingPoints: 15 })
  expect(echoDensity(list[1]!)).toBeNull()
})
