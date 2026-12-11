import { describe, expect, test } from 'bun:test'
import { testCatalog } from '../data/catalog.fixtures'
import type { BazaarMatch } from '../data/lookup'
import { auctionVariants, guessedNames, pickVariant, placeVariants, variantLabel } from './variants'

const catalog = testCatalog({
  bestiary: [
    { key: 'nomadblue', name: 'Nomad', wiki: 'Nomad (Blue)', difficulty: 'Easy', gid: 776 },
    { key: 'nomadbasic', name: 'Nomad', wiki: 'Nomad (Basic)', difficulty: 'Easy', gid: 310 },
    { key: 'nomadfemale', name: 'Nomad', wiki: 'Nomad (Female)', difficulty: 'Easy', gid: 777 },
    { key: 'toad', name: 'Toad', difficulty: 'Easy', gid: 262 },
  ],
})

const match = (over: Partial<BazaarMatch> = {}): BazaarMatch => ({
  auctionId: 1, name: 'X', world: 'Antica', vocation: 'Knight', level: 100, sex: 'male', auctionDate: '2026-12-01',
  achievement: [], bestiary: ['nomadbasic', 'nomadblue', 'toad'], bosstiary: [], quest: [], mount: [], outfit: {},
  steps: { bestiary: { nomadbasic: 4, nomadblue: 1, toad: 2 }, bosstiary: {} },
  title: null, animus: ['nomadbasic'], echo: [], unknown: [], ...over,
})

describe('monsters the game names alike', () => {
  test("an auction's rows of a shared name, in race id order", () => {
    expect(auctionVariants(catalog, match())).toEqual([
      {
        name: 'Nomad',
        keys: ['nomadbasic', 'nomadblue', 'nomadfemale'],
        rows: [
          { key: 'nomadbasic', step: 4, animus: true, echo: false },
          { key: 'nomadblue', step: 1, animus: false, echo: false },
        ],
      },
    ])
  })

  test('picking a variant another row has swaps them; placing moves steps and badges along', () => {
    const rows = ['nomadbasic', 'nomadblue']
    // The completed row is the Female Nomad; then the started one the Basic.
    let picked = pickVariant({}, rows, 'nomadbasic', 'nomadfemale')
    picked = pickVariant(picked, rows, 'nomadblue', 'nomadbasic')
    expect(picked).toEqual({ nomadbasic: 'nomadfemale', nomadblue: 'nomadbasic' })
    const placed = placeVariants(match(), picked)
    expect(placed.bestiary).toEqual(['nomadfemale', 'nomadbasic', 'toad'])
    expect(placed.steps.bestiary).toEqual({ nomadfemale: 4, nomadbasic: 1, toad: 2 })
    expect(placed.animus).toEqual(['nomadfemale'])
    // Two rows never end up on one variant.
    expect(pickVariant({}, rows, 'nomadblue', 'nomadbasic')).toEqual({ nomadblue: 'nomadbasic', nomadbasic: 'nomadblue' })
    expect(placeVariants(match(), {})).toEqual(match())
  })

  test('labels and the guess note', () => {
    expect(variantLabel({ name: 'Nomad', wiki: 'Nomad (Blue)' })).toBe('Nomad (Blue)')
    expect(variantLabel({ name: 'Toad', wiki: 'Toad' })).toBe('Toad')
    expect(guessedNames(catalog, { id: 'snapshot:1', bestiary: ['nomadblue'] })).toEqual(['Nomad'])
    // A saved character's are the player's own.
    expect(guessedNames(catalog, { id: 'c1', bestiary: ['nomadblue'] })).toEqual([])
  })
})
