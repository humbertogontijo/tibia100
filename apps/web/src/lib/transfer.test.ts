import { describe, expect, test } from 'bun:test'
import { normalizeLookup, withExtras, type Catalog, type SiteCatalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { exportAs, readTransfer } from './transfer'

;(globalThis as { location?: unknown }).location ??= { origin: 'https://tibia100.test' }

function catalog(): Catalog {
  const raw = {
    achievement: [{ key: '2', name: 'Chorister', gid: 2, did: 2 }],
    bestiary: [
      { key: 'toad', name: 'Toad', difficulty: 'Easy', gid: 262, did: 1 },
      { key: 'bogfrog', name: 'Bog Frog', difficulty: 'Trivial', gid: 1, did: 8 },
      { key: 'crustaceagigantica', name: 'Crustacea Gigantica', difficulty: 'Medium', rare: true, gid: 697, did: 23 },
    ],
    bosstiary: [
      { key: 'abyssador', name: 'Abyssador', class: 'Archfoe', gid: 887, did: 1 },
      { key: 'adlerauge', name: 'Adlerauge', class: 'Bane', gid: 2000, did: 337 },
    ],
    quest: [
      { key: 'a_fathers_burden', name: "A Father's Burden", gid: 4, did: 1 },
      { key: '20_years_a_cook', name: '20 Years a Cook', did: 228 },
    ],
    outfit: [{ key: 'deepling', name: 'Deepling', gid: 463, did: 20 }],
    mount: [{ key: '1257', name: 'Blue Rolling Barrel', ids: ['1257'], gid: 156, did: 4 }],
    title: [{ key: 'aeternal', name: 'Aeternal', permanent: true, gid: 82, did: 83 }, { key: 'adeptenhancer', name: 'Adept Enhancer', permanent: false, did: 97 }],
    charm: [{ key: 'curse', name: 'Curse', type: 'Major', costs: [360, 540, 1800], gid: 5, did: 5 }],
    storeOutfit: [{ key: 'arena_champion', name: 'Arena Champion', male: 884, female: 885, gid: 884, did: 54 }],
    storeMount: [{ key: '728', name: 'Batcat', ids: ['728'], gid: 77, did: 72 }],
  } as unknown as SiteCatalog
  const index = {} as Catalog['index']
  const byName = {} as Catalog['byName']
  for (const m of ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount'] as const) {
    const list = raw[m] as { key: string; name: string }[]
    ;(index as Record<string, Map<string, unknown>>)[m] = new Map(list.map((e) => [e.key, e]))
    ;(byName as Record<string, Map<string, string>>)[m] = new Map(list.map((e) => [normalizeLookup(e.name), e.key]))
  }
  const title = raw.title!
  return withExtras({ ...raw, title, titleIndex: new Map(title.map((t) => [t.key, t])), index, byName })
}

const zero: Character = {
  id: 'c1', name: 'Zero Curse', world: 'Antica', vocation: 'Knight', level: 100, sex: 'male',
  source: { kind: 'manual' }, achievement: ['2'], bestiary: ['toad'], bosstiary: ['abyssador'], quest: ['20_years_a_cook'],
  mount: ['1257'], outfit: { deepling: 3 }, title: ['aeternal'], echo: ['toad'], animus: [],
  steps: { bestiary: { toad: 4 }, bosstiary: { abyssador: 2 } },
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('transfer', () => {
  const cat = catalog()
  const lists = (c: Character) => ({
    achievement: c.achievement, bestiary: c.bestiary, bosstiary: c.bosstiary, quest: c.quest, mount: c.mount,
    outfit: c.outfit, title: c.title, echo: c.echo, steps: c.steps,
  })

  test('a share link carries the whole character file, compactly', () => {
    const rich: Character = {
      ...zero,
      kills: { bestiary: { toad: 612 } },
      notes: { 'quest:20_years_a_cook': 'cake' },
      foreign: { mounts: [{ id: 81, name: 'Bogwurm' }] },
      questActive: ['a_fathers_burden'],
      charms: { curse: 2 },
      storeOutfit: { arena_champion: 3 },
      storeMount: ['728'],
      showcase: ['mount:1257'],
      mapAreas: 40,
      mapAreaTotal: 120,
      promoted: true,
      unobtainable: ['deepling'],
      extra: { bosstiary: { abyssador: { stage: 1 } } },
    }
    const r = readTransfer(exportAs(rich, 'link', cat).text, cat)
    expect(r?.kind).toBe('link')
    if (r?.kind !== 'link') return
    const c = r.character
    expect(c.source.kind).toBe('shared')
    expect(lists(c)).toEqual(lists(rich))
    expect(c.kills?.bestiary).toEqual({ toad: 612 })
    expect(c.notes).toEqual(rich.notes!)
    expect(c.foreign).toEqual(rich.foreign!)
    expect(c.questActive).toEqual(['a_fathers_burden'])
    expect(c.charms).toEqual({ curse: 2 })
    expect(c.storeOutfit).toEqual({ arena_champion: 3 })
    expect(c.storeMount).toEqual(['728'])
    expect(c.showcase).toEqual(['mount:1257'])
    expect([c.mapAreas, c.mapAreaTotal]).toEqual([40, 120])
    // Details without a short form, and fields Draptor writes that we don't use.
    expect(c.promoted).toBe(true)
    expect(c.unobtainable).toEqual(['deepling'])
    expect(c.extra).toEqual(rich.extra!)
  })

  test('our file reads back as the same character, even before the catalog loads', () => {
    const out = exportAs(zero, 'file', cat)
    expect(out.fileName).toMatch(/^Zero_Curse_\d{4}-\d{2}-\d{2}_\d{9}_CharacterData\.json$/)
    const r = readTransfer(out.text, null)
    expect(r?.kind).toBe('file')
    if (r?.kind !== 'file') return
    expect(r.character.id).toBe('c1')
    expect(r.character.world).toBe('Antica')
    expect(lists(r.character)).toEqual(lists(zero))
  })

  test('a Draptor file reads back by Draptor id, named by its file name', () => {
    const { text } = exportAs(zero, 'draptor', cat)
    // Draptor's own files carry no name; ours for Draptor do. Strip it to look like theirs.
    const theirs = JSON.parse(text)
    delete theirs.name
    expect(readTransfer(JSON.stringify(theirs), null)?.kind).toBe('needsCatalog')
    const r = readTransfer(JSON.stringify(theirs), cat, 'Zero_Curse_2026-12-07_204852598_CharacterData.json')
    expect(r?.kind).toBe('draptor')
    if (r?.kind !== 'draptor') return
    expect(r.name).toBe('Zero Curse')
    expect(r.read.data.achievement).toEqual(['2'])
    expect(r.read.data.mount).toEqual(['1257'])
    expect(r.read.data.steps.bestiary).toEqual({ toad: 4 })
    expect(r.read.unmatched).toEqual([])
  })

  test('the chosen file format decides how a file reads', () => {
    const ours = exportAs(zero, 'file', cat).text
    const theirs = exportAs(zero, 'draptor', cat).text
    expect(readTransfer(ours, cat, undefined, 'file')?.kind).toBe('file')
    // Ours read as Draptor's: merged into the character of its name, only adding.
    const merged = readTransfer(ours, cat, undefined, 'draptor')
    expect(merged?.kind).toBe('draptor')
    if (merged?.kind === 'draptor') expect(merged.name).toBe('Zero Curse')
    expect(readTransfer(theirs, cat, undefined, 'file')).toEqual({ kind: 'wrongFormat', detected: 'draptor' })
    expect(readTransfer(theirs, cat, undefined, 'draptor')?.kind).toBe('draptor')
  })

  test('auction links and junk', () => {
    expect(readTransfer('https://tibia100.test/snapshot/auction#123', cat)).toEqual({ kind: 'auction', auctionId: 123 })
    expect(readTransfer('{"hello": 1}', cat)).toBeNull()
    expect(readTransfer('not a link', cat)).toBeNull()
    expect(readTransfer('   ', cat)).toBeNull()
  })
})
