import { describe, expect, test } from 'bun:test'
import type { Catalog } from './catalog'
import { testCatalog } from './catalog.fixtures'
import type { Character } from './characters'
import { characterFileName, fromCharacterFile, toCharacterFile, type CharacterFile } from './characterFile'

function catalog(): Catalog {
  const raw = {
    achievement: [{ key: '2', name: 'Chorister', gid: 2 }],
    bestiary: [
      { key: 'toad', name: 'Toad', difficulty: 'Easy', gid: 262 },
      { key: 'bogfrog', name: 'Bog Frog', difficulty: 'Trivial', gid: 1 },
      { key: 'crustaceagigantica', name: 'Crustacea Gigantica', difficulty: 'Medium', rare: true, gid: 697 },
      { key: 'nomadbasic', name: 'Nomad', wiki: 'Nomad (Basic)', difficulty: 'Easy', gid: 310 },
      { key: 'nomadblue', name: 'Nomad', wiki: 'Nomad (Blue)', difficulty: 'Easy', gid: 776 },
      { key: 'horsegrey', name: 'Horse', wiki: 'Horse (Grey)', difficulty: 'Trivial', gid: 750 },
    ],
    bosstiary: [
      { key: 'abyssador', name: 'Abyssador', class: 'Archfoe', gid: 887 },
      { key: 'adlerauge', name: 'Adlerauge', class: 'Bane', gid: 2000 },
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
      { key: 'a_fathers_burden', name: "A Father's Burden", line: 'a_fathers_burden' },
      { key: '20_years_a_cook', name: '20 Years a Cook', line: '20_years_a_cook' },
      { key: 'aritos_task', name: "Arito's Task", line: 'tibia_tales' },
      { key: 'hidden_threats', name: 'Hidden Threats', line: 'tibia_tales' },
    ],
    outfit: [{ key: 'deepling', name: 'Deepling', gid: 463 }],
    mount: [{ key: '1257', name: 'Blue Rolling Barrel', ids: ['1257'], gid: 156 }],
    title: [{ key: 'aeternal', name: 'Aeternal', permanent: true, gid: 82 }, { key: 'adeptenhancer', name: 'Adept Enhancer', permanent: false }],
    charm: [{ key: 'curse', name: 'Curse', type: 'Major', costs: [360, 540, 1800], gid: 5 }],
    storeOutfit: [{ key: 'arena_champion', name: 'Arena Champion', male: 884, female: 885, gid: 884 }],
    storeMount: [{ key: '728', name: 'Batcat', ids: ['728'], gid: 77 }],
  }
  return testCatalog(raw)
}

/** A file in the game's ids, as another export of ours would write it. */
const gameFile: CharacterFile = {
  version: 1,
  exported_at: '2026-12-07T17:50:39-06:00',
  ids: 'game',
  sections: {
    achievements: [{ id: 2, name: 'Chorister' }, { id: 99999, name: 'Not Real' }],
    bestiary: [
      { id: 262, name: 'Toad', progress: 100, kills: 500 },
      { id: 1, name: 'Bog Frog', progress: 40, kills: 100 },
      { id: 697, name: 'Crustacea Gigantica', progress: 100, kills: 5 },
    ],
    echo_wardens: [{ id: 262, name: 'Toad' }],
    bosstiary: [
      { id: 887, name: 'Abyssador', progress: 33.33, kills: 20, stage: 0 },
      { id: 2000, name: 'Adlerauge', progress: 100, kills: 300, stage: 0 },
    ],
    charms: [{ id: 5, name: 'Curse', stage: 1 }],
    animus_mastery: [{ id: 262, name: 'Toad', stage: 2, soul_cores: 0 }],
    mounts: [{ id: 156, name: 'Blue Rolling Barrel' }, { id: 77, name: 'Batcat' }, { id: 81, name: 'Bogwurm' }],
    outfits: [{ id: 463, name: 'Deepling', progress: 3, status: 2 }],
    quests: [
      { id: 47, name: "A Father's Burden", stage: 1, note: 'x' },
      { id: 175, name: '20 Years a Cook', stage: 2, note: 'done' },
      { id: 8, name: "Arito's Task", stage: 1, note: null },
      { id: 3, name: 'Adorned UH Rune', stage: 0, note: null },
    ],
    titles: [{ id: 82, name: 'Aeternal' }],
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

  test('reads a file by its game ids', () => {
    const { data, unmatched, matched } = fromCharacterFile(gameFile, cat)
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
    expect(data.charms).toEqual({ curse: 1 })
    expect(data.title).toEqual(['aeternal'])
    expect(data.echo).toEqual(['toad'])
    expect(data.animus).toEqual(['toad'])
    expect(unmatched).toEqual([
      { section: 'achievements', name: 'Not Real' },
      { section: 'mounts', name: 'Bogwurm' },
      { section: 'quests', name: 'Adorned UH Rune' },
    ])
    expect(matched).toBe(16)
    // Kept as they came: what we can't place, the animus not unlocked.
    expect(data.foreign.mounts).toEqual([{ id: 81, name: 'Bogwurm' }])
    expect(data.foreign.quests).toEqual([{ id: 3, name: 'Adorned UH Rune', stage: 0, note: null }])
  })

  test("another tracker's file is read by name, not by its own ids", () => {
    // Draptor numbers its own lists: its Toad is 1, which is Bog Frog's race id.
    const draptorFile: CharacterFile = {
      version: 1,
      exported_at: '2026-12-07T17:50:39-06:00',
      sections: {
        bestiary: [{ id: 1, name: 'Toad', progress: 100, kills: 500 }],
        bosstiary: [{ id: 1, name: 'Abyssador', progress: 33.33, kills: 20 }],
        outfits: [{ id: 20, name: 'Deepling Outfit', progress: 3, status: 2 }],
      },
    }
    const { data, unmatched } = fromCharacterFile(draptorFile, cat)
    expect(data.bestiary).toEqual(['toad'])
    expect(data.bosstiary).toEqual(['abyssador'])
    expect(data.outfit).toEqual({ deepling: 3 })
    expect(unmatched).toEqual([])
  })

  test("another tracker's names for monsters the game names alike", () => {
    // Draptor: plain "Nomad" is Nomad (Basic); the others carry the wiki's words; "Gray" for Grey.
    const draptorFile: CharacterFile = {
      version: 1,
      exported_at: '2026-12-07T17:50:39-06:00',
      sections: {
        bestiary: [
          { id: 211, name: 'Nomad', progress: 100, kills: 500 },
          { id: 232, name: 'Nomad (Blue)', progress: 10, kills: 5 },
          { id: 421, name: 'Horse (Gray)', progress: 100, kills: 300 },
        ],
        animus_mastery: [{ id: 211, name: 'Nomad', stage: 2 }],
      },
    }
    const { data, unmatched } = fromCharacterFile(draptorFile, cat)
    expect(data.bestiary).toEqual(['nomadbasic', 'nomadblue', 'horsegrey'])
    expect(data.animus).toEqual(['nomadbasic'])
    expect(unmatched).toEqual([])
  })

  test('our file round-trips, with game ids, and reads back without the catalog', () => {
    const c: Character = {
      ...character(),
      achievement: ['2'],
      bestiary: ['toad'],
      steps: { bestiary: { toad: 4 } },
      kills: { bestiary: { toad: 500 } },
      quest: ['20_years_a_cook'],
      questActive: ['a_fathers_burden'],
      mount: ['1257'],
      storeMount: ['728'],
      outfit: { deepling: 3 },
      storeOutfit: { arena_champion: 1 },
      charms: { curse: 1 },
      title: ['aeternal'],
      notes: { 'quest:20_years_a_cook': 'done' },
      showcase: ['achievement:2'],
    }
    const file = toCharacterFile(c, cat)
    expect(file.ids).toBe('game')
    expect(file.name).toBe('Zero Curse')
    expect(file.sections.bestiary![0]).toEqual({ id: 262, name: 'Toad', key: 'toad', step: 4, kills: 500, progress: 100 })
    expect(file.sections.titles).toEqual([{ id: 82, name: 'Aeternal', key: 'aeternal' }])
    expect(file.sections.mounts).toEqual([
      { id: 156, name: 'Blue Rolling Barrel', key: '1257' },
      { id: 77, name: 'Batcat', key: '728', store: true },
    ])
    expect(file.sections.charms).toEqual([{ id: 5, name: 'Curse', key: 'curse', stage: 1 }])
    expect(file.sections.quest_lines!.map((q) => [q.id, q.key, q.stage])).toEqual([[175, '20_years_a_cook', 2], [47, 'a_fathers_burden', 1]])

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
    expect(back.data.quest).toEqual(['20_years_a_cook'])
    expect(back.data.notes).toEqual({ 'quest:20_years_a_cook': 'done' })
  })

  test('our export uses the game ids, and null where a game id is not known', () => {
    const c = { ...character(), title: ['aeternal', 'adeptenhancer'], bestiary: ['toad'], steps: { bestiary: { toad: 3 } } }
    const file = toCharacterFile(c, cat)
    expect(file.sections.titles!.map((t) => t.id)).toEqual([82, null])
    // Step 3 of an Easy monster: at least 250 kills, half way.
    expect(file.sections.bestiary).toEqual([{ id: 262, name: 'Toad', key: 'toad', step: 3, kills: 250, progress: 50 }])
  })

  test('a file names its entries by key before the catalog loads, and keeps what it cannot place', () => {
    const c = { ...character(), bosstiary: ['abyssador'], animus: ['toad'] }
    const file = toCharacterFile(c, cat)
    expect(file.sections.bosstiary).toEqual([{ id: 887, name: 'Abyssador', key: 'abyssador' }])
    expect(file.sections.animus_mastery).toEqual([{ id: 262, name: 'Toad', key: 'toad', stage: 2 }])
    const back = fromCharacterFile(JSON.parse(JSON.stringify(file)), null).data
    expect(back.bosstiary).toEqual(['abyssador'])
    expect(back.animus).toEqual(['toad'])
  })

  test("fields we don't use survive the trip through our file", () => {
    const theirs: CharacterFile = {
      version: 1,
      exported_at: '2026-12-07T17:50:39-06:00',
      ids: 'game',
      sections: {
        bosstiary: [{ id: 887, name: 'Abyssador', progress: 33.33, kills: 20, stage: 1 }],
        animus_mastery: [
          { id: 262, name: 'Toad', stage: 2, soul_cores: 99 },
          { id: 1, name: 'Bog Frog', stage: 1, soul_cores: 3 },
        ],
      },
    }
    const { data } = fromCharacterFile(theirs, cat)
    expect(data.extra).toEqual({
      bosstiary: { abyssador: { stage: 1 } },
      animus_mastery: { toad: { soul_cores: 99 }, bogfrog: { stage: 1, soul_cores: 3 } },
    })
    const c: Character = { ...character(), ...data }
    const strip = (rows: unknown[] | undefined) => rows?.map((r) => { const { key: _k, step: _s, ...rest } = r as Record<string, unknown>; return rest })
    const out = toCharacterFile(c, cat)
    expect(strip(out.sections.bosstiary)).toEqual(theirs.sections.bosstiary!)
    expect(strip(out.sections.animus_mastery)).toEqual(theirs.sections.animus_mastery!)
    // And through our own stored file.
    const stored = fromCharacterFile(JSON.parse(JSON.stringify(toCharacterFile(c, cat))), null)
    expect(stored.data.extra).toEqual(data.extra)
  })

  test('file names', () => {
    expect(characterFileName('Zero Curse', new Date(2026, 11, 7, 20, 48, 52, 598))).toBe('Zero_Curse_2026-12-07_204852598_CharacterData.json')
  })
})

describe('sections we do not know', () => {
  test('are kept whole and written back, so a newer file loses nothing', () => {
    const file: CharacterFile = {
      version: 1,
      exported_at: '2026-12-07T17:50:39-06:00',
      ids: 'game',
      sections: { achievements: [{ id: 2, name: 'Chorister' }], weapon_proficiency: [{ id: 9, name: 'Sword', level: 3 }] } as CharacterFile['sections'],
    }
    const { data } = fromCharacterFile(file, catalog())
    expect(data.foreign.weapon_proficiency).toEqual([{ id: 9, name: 'Sword', level: 3 }])
    const c: Character = { ...character(), ...data }
    const out = toCharacterFile(c, catalog()) as unknown as { sections: Record<string, unknown> }
    expect(out.sections.weapon_proficiency).toEqual([{ id: 9, name: 'Sword', level: 3 }])
  })
})
