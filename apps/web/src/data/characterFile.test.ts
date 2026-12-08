import { describe, expect, test } from 'bun:test'
import { normalizeLookup, withExtras, type Catalog, type SiteCatalog } from './catalog'
import type { Character } from './characters'
import {
  characterFileName,
  fromCharacterFile,
  mergeFileData,
  nameFromCharacterFileName,
  toCharacterFile,
  type CharacterFile,
} from './characterFile'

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
      { key: 'a_fathers_burden', name: "A Father's Burden", gid: 47 },
      { key: '20_years_a_cook', name: '20 Years a Cook', gid: 175 },
    ],
    questLine: [
      { key: 'a_fathers_burden', name: "A Father's Burden", gid: 47, tracked: true, quests: ['a_fathers_burden'] },
      { key: '20_years_a_cook', name: '20 Years a Cook', gid: 175, tracked: true, quests: ['20_years_a_cook'] },
      { key: 'tibia_tales', name: 'Tibia Tales', gid: 25, quests: ['aritos_task', 'hidden_threats'] },
    ],
    subquest: [
      { key: 'a_fathers_burden', name: "A Father's Burden", line: 'a_fathers_burden', did: 1 },
      { key: '20_years_a_cook', name: '20 Years a Cook', line: '20_years_a_cook', did: 228 },
      { key: 'aritos_task', name: "Arito's Task", line: 'tibia_tales', did: 8 },
      { key: 'hidden_threats', name: 'Hidden Threats', line: 'tibia_tales', did: 65 },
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

/** Shaped like Tibia Draptor's own export: its ids, no `key`, kills instead of steps. */
const draptorFile: CharacterFile = {
  version: 1,
  exported_at: '2026-12-07T17:50:39-06:00',
  sections: {
    achievements: [{ id: 2, name: 'Chorister' }, { id: 99999, name: 'Not Real' }],
    bestiary: [
      { id: 1, name: 'Toad', progress: 100, kills: 500 },
      { id: 8, name: 'Bog Frog', progress: 40, kills: 100 },
      { id: 23, name: 'Crustacea Gigantica', progress: 100, kills: 5 },
    ],
    echo_wardens: [{ id: 1, name: 'Toad' }],
    bosstiary: [
      { id: 1, name: 'Abyssador', progress: 33.33, kills: 20, stage: 0 },
      { id: 337, name: 'Adlerauge', progress: 100, kills: 300, stage: 0 },
    ],
    charms: [{ id: 5, name: 'Curse', stage: 1 }],
    animus_mastery: [
      { id: 1, name: 'Toad', stage: 2, soul_cores: 0 },
      { id: 8, name: 'Bog Frog', stage: 0, soul_cores: 98 },
    ],
    mounts: [{ id: 4, name: 'Blue Rolling Barrel' }, { id: 72, name: 'Batcat' }, { id: 81, name: 'Bogwurm' }],
    outfits: [{ id: 20, name: 'Deepling', progress: 3, status: 2 }, { id: 54, name: 'Arena Champion', progress: 1, status: 1 }],
    quests: [
      { id: 1, name: "A Father's Burden", stage: 1, note: 'x' },
      { id: 228, name: '20 Years a Cook', stage: 2, note: 'done' },
      { id: 8, name: "Arito's Task", stage: 1, note: null },
      { id: 3, name: 'Adorned UH Rune', stage: 0, note: null },
    ],
    titles: [{ id: 83, name: 'Aeternal' }],
  },
}

function character(): Character {
  return {
    id: 'c1', name: 'Zero Curse', world: 'Antica', vocation: 'Knight', level: 100, sex: 'male',
    source: { kind: 'manual' }, achievement: [], bestiary: [], bosstiary: [], quest: [], mount: [], outfit: {},
    title: [], echo: [], animus: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('character files', () => {
  const cat = catalog()

  test('reads a Draptor file by Draptor id', () => {
    const { data, unmatched, matched } = fromCharacterFile(draptorFile, cat)
    expect(data.achievement).toEqual(['2'])
    expect(data.bestiary).toEqual(['toad', 'bogfrog', 'crustaceagigantica'])
    // Easy 500 → completed; Trivial 100 → past the second threshold; very rare 5 → completed.
    expect(data.steps.bestiary).toEqual({ toad: 4, bogfrog: 3, crustaceagigantica: 4 })
    // Archfoe 20 → Expertise; Bane 300 → Mastery.
    expect(data.steps.bosstiary).toEqual({ abyssador: 2, adlerauge: 3 })
    expect(data.kills.bestiary?.bogfrog).toBe(100)
    expect(data.quest).toEqual(['20_years_a_cook'])
    expect(data.questActive).toEqual(['a_fathers_burden'])
    expect(data.notes).toEqual({ 'quest:20_years_a_cook': 'done', 'quest:a_fathers_burden': 'x' })
    // A quest that is a whole tracked line goes on the line; one of several stays a quest.
    expect(data.subquest).toEqual({ aritos_task: 1 })
    expect(data.mount).toEqual(['1257'])
    expect(data.storeMount).toEqual(['728'])
    expect(data.outfit).toEqual({ deepling: 3 })
    expect(data.storeOutfit).toEqual({ arena_champion: 1 })
    expect(data.charms).toEqual({ curse: 1 })
    expect(data.title).toEqual(['aeternal'])
    expect(data.echo).toEqual(['toad'])
    expect(data.animus).toEqual(['toad'])
    expect(unmatched).toEqual([
      { section: 'achievements', name: 'Not Real' },
      { section: 'mounts', name: 'Bogwurm' },
      { section: 'quests', name: 'Adorned UH Rune' },
    ])
    expect(matched).toBe(17)
    // Kept as they came: what we can't place, the animus not unlocked.
    expect(data.foreign.mounts).toEqual([{ id: 81, name: 'Bogwurm' }])
    expect(data.foreign.quests).toEqual([{ id: 3, name: 'Adorned UH Rune', stage: 0, note: null }])
    expect(data.foreign.animus_mastery).toHaveLength(1)
    expect(data.foreign.charms).toBeUndefined()
  })

  test('our file round-trips, with game ids, and reads back without the catalog', () => {
    const c = mergeFileData(character(), fromCharacterFile(draptorFile, cat).data)
    c.showcase = ['achievement:2']
    const file = toCharacterFile(c, cat)
    expect(file.ids).toBe('game')
    expect(file.name).toBe('Zero Curse')
    expect(file.sections.bestiary![0]).toEqual({ id: 262, name: 'Toad', key: 'toad', step: 4, kills: 500, progress: 100 })
    expect(file.sections.titles).toEqual([{ id: 82, name: 'Aeternal', key: 'aeternal' }])
    expect(file.sections.mounts).toEqual([
      { id: 156, name: 'Blue Rolling Barrel', key: '1257' },
      { id: 77, name: 'Batcat', key: '728', store: true },
      { id: 81, name: 'Bogwurm' },
    ])
    expect(file.sections.charms).toEqual([{ id: 5, name: 'Curse', key: 'curse', stage: 1 }])
    expect(file.sections.quest_lines!.map((q) => [q.id, q.key, q.stage])).toEqual([[175, '20_years_a_cook', 2], [47, 'a_fathers_burden', 1]])
    // Quests have no game id; their quest line's goes with them.
    expect(file.sections.quests).toEqual([
      { id: null, name: "Arito's Task", key: 'aritos_task', stage: 1, note: null, line: 25 },
      { id: 3, name: 'Adorned UH Rune', stage: 0, note: null },
    ])

    const back = fromCharacterFile(JSON.parse(JSON.stringify(file)), null)
    expect(back.details.showcase).toEqual(['achievement:2'])
    expect(back.data.bestiary).toEqual(c.bestiary)
    expect(back.data.steps).toEqual(c.steps!)
    expect(back.data.outfit).toEqual(c.outfit)
    // Store items come back as store items even before the catalog loads.
    expect(back.data.storeMount).toEqual(['728'])
    expect(back.data.storeOutfit).toEqual({ arena_champion: 1 })
    expect(back.data.charms).toEqual({ curse: 1 })
    expect(back.data.questActive).toEqual(['a_fathers_burden'])
    expect(back.data.subquest).toEqual({ aritos_task: 1 })
    expect(back.data.foreign).toEqual(c.foreign!)
  })

  test('a Draptor export uses its ids and leaves out what it has none for', () => {
    const c = { ...character(), title: ['aeternal', 'adeptenhancer'], bestiary: ['toad'], steps: { bestiary: { toad: 3 } } }
    const file = toCharacterFile(c, cat, 'draptor')
    expect(file.sections.titles!.map((t) => t.id)).toEqual([83, 97])
    // Step 3 of an Easy creature: at least 250 kills, half way.
    expect(file.sections.bestiary).toEqual([{ id: 1, name: 'Toad', key: 'toad', step: 3, kills: 250, progress: 50 }])
    expect(toCharacterFile(c, cat, 'game').sections.titles!.map((t) => t.id)).toEqual([82, null])
  })

  test('a Draptor export writes quests only: a tracked line that is one quest goes as that quest', () => {
    const c = {
      ...character(),
      quest: ['20_years_a_cook'],
      questActive: ['a_fathers_burden'],
      subquest: { hidden_threats: 2 },
      notes: { 'quest:a_fathers_burden': 'x' },
    }
    const file = toCharacterFile(c, cat, 'draptor')
    expect(file.sections.quest_lines).toBeUndefined()
    expect(file.sections.quests).toEqual([
      { id: 65, name: 'Hidden Threats', key: 'hidden_threats', stage: 2, note: null },
      { id: 228, name: '20 Years a Cook', key: '20_years_a_cook', stage: 2, note: null },
      { id: 1, name: "A Father's Burden", key: 'a_fathers_burden', stage: 1, note: 'x' },
    ])
    // And reads back the same.
    const back = fromCharacterFile(JSON.parse(JSON.stringify(file)), cat).data
    expect([back.quest, back.questActive, back.subquest]).toEqual([['20_years_a_cook'], ['a_fathers_burden'], { hidden_threats: 2 }])
  })

  test("a Draptor export carries every field Draptor's replace import requires", () => {
    // A boss and a creature with no step known, and an Animus Mastery: nothing to say about kills,
    // stage or Soul Cores, but Draptor skips the row (and refuses the import) when one is missing.
    const c = { ...character(), bestiary: ['bogfrog'], bosstiary: ['abyssador'], animus: ['toad'] }
    const file = toCharacterFile(c, cat, 'draptor')
    expect(file.sections.bestiary).toEqual([{ id: 8, name: 'Bog Frog', key: 'bogfrog', kills: 1, progress: 0 }])
    expect(file.sections.bosstiary).toEqual([{ id: 1, name: 'Abyssador', key: 'abyssador', kills: 1, progress: 0, stage: 0 }])
    expect(file.sections.animus_mastery).toEqual([{ id: 1, name: 'Toad', key: 'toad', stage: 2, soul_cores: 0 }])
    // Our own file says only what we know.
    expect(toCharacterFile(c, cat, 'game').sections.bosstiary).toEqual([{ id: 887, name: 'Abyssador', key: 'abyssador' }])
  })

  test("fields we don't use survive the trip back to Draptor", () => {
    const theirs: CharacterFile = {
      version: 1,
      exported_at: '2026-12-07T17:50:39-06:00',
      sections: {
        bosstiary: [{ id: 1, name: 'Abyssador', progress: 33.33, kills: 20, stage: 1 }],
        animus_mastery: [
          { id: 1, name: 'Toad', stage: 2, soul_cores: 99 },
          { id: 8, name: 'Bog Frog', stage: 1, soul_cores: 3 },
        ],
      },
    }
    const { data } = fromCharacterFile(theirs, cat)
    expect(data.extra).toEqual({
      bosstiary: { abyssador: { stage: 1 } },
      animus_mastery: { toad: { soul_cores: 99 }, bogfrog: { stage: 1, soul_cores: 3 } },
    })
    const c = mergeFileData(character(), data)
    const strip = (rows: unknown[] | undefined) => rows?.map((r) => { const { key: _k, step: _s, ...rest } = r as Record<string, unknown>; return rest })
    const out = toCharacterFile(c, cat, 'draptor')
    expect(strip(out.sections.bosstiary)).toEqual(theirs.sections.bosstiary!)
    expect(strip(out.sections.animus_mastery)).toEqual(theirs.sections.animus_mastery!)
    // And through our own stored file.
    const stored = fromCharacterFile(JSON.parse(JSON.stringify(toCharacterFile(c, cat))), null)
    expect(stored.data.extra).toEqual(data.extra)
  })

  test('file names', () => {
    expect(nameFromCharacterFileName('Zero_Curse_2026-12-07_204852598_CharacterData.json')).toBe('Zero Curse')
    expect(nameFromCharacterFileName('Zero_Curse_2026-12-07_204852598_CharacterData (1).json')).toBe('Zero Curse')
    expect(nameFromCharacterFileName('backup.json')).toBeNull()
    expect(characterFileName('Zero Curse', new Date(2026, 11, 7, 20, 48, 52, 598))).toBe('Zero_Curse_2026-12-07_204852598_CharacterData.json')
  })
})

describe('sections we do not know', () => {
  test("are kept whole and written back (a section Draptor adds later isn't lost)", () => {
    const file: CharacterFile = {
      version: 1,
      exported_at: '2026-12-07T17:50:39-06:00',
      sections: { achievements: [{ id: 2, name: 'Chorister' }], weapon_proficiency: [{ id: 9, name: 'Sword', level: 3 }] } as CharacterFile['sections'],
    }
    const { data } = fromCharacterFile(file, catalog())
    expect(data.foreign.weapon_proficiency).toEqual([{ id: 9, name: 'Sword', level: 3 }])
    const c = mergeFileData(character(), data)
    const out = toCharacterFile(c, catalog(), 'draptor') as unknown as { sections: Record<string, unknown> }
    expect(out.sections.weapon_proficiency).toEqual([{ id: 9, name: 'Sword', level: 3 }])
    // No gem mods: the section is left out of Draptor's file.
    expect('gem_mods' in out.sections).toBe(false)
  })
})
