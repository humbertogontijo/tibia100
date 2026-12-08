import { describe, expect, test } from 'bun:test'
import { decodeCollection, encodeCollection, type Collection } from './collections'

describe('collection links', () => {
  test('carry name, description, sections and items of every kind', () => {
    const c: Collection = {
      id: 'x',
      name: 'Roshamuul before moving on',
      description: 'Nightmare Isles stuff',
      updatedAt: '2026-12-07T00:00:00.000Z',
      sections: [
        { id: 's1', name: 'Hunts', items: [{ kind: 'bestiary', key: 'frazzlemaw' }, { kind: 'bosstiary', key: 'gazharagoth' }] },
        { id: 's2', name: 'Rewards', items: [{ kind: 'outfit', key: 'dreamwarden' }, { kind: 'title', key: 'dreamer' }, { kind: 'achievement', key: '123' }] },
      ],
    }
    const back = decodeCollection(`#${encodeCollection(c)}`)!
    expect(back.name).toBe(c.name)
    expect(back.description).toBe(c.description)
    expect(back.sections.map((s) => [s.name, s.items])).toEqual(c.sections.map((s) => [s.name, s.items]))
  })

  test('a broken link reads as nothing', () => {
    expect(decodeCollection('#not-a-collection')).toBeNull()
  })
})
