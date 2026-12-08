import { describe, expect, test } from 'bun:test'
import type { Catalog, SiteCatalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { charmBudget } from './charms'
import { bestiaryPlan, bossPlan, completionOf, huntingAreas, maxParts, ownedTitles, provenTitles, titlePlan, outfitPlan, titleName } from './completion'

function catalog(): Catalog {
  const raw = {
    bestiary: [
      { key: 'rat', name: 'Rat', holders: 10, class: 'Mammal', difficulty: 'Harmless', loc: ['Thais'] },
      { key: 'wolf', name: 'Wolf', holders: 5, class: 'Mammal', difficulty: 'Easy', loc: ['Thais'] },
      { key: 'panther', name: 'Midnight Panther', holders: 1, class: 'Magical', difficulty: 'Medium', rare: true },
    ],
    bosstiary: [
      { key: 'zug', name: 'Zugurosh', holders: 3, class: 'Bane' },
      { key: 'ferumbras', name: 'Ferumbras', holders: 1, class: 'Nemesis' },
    ],
    achievement: [
      { key: '1', name: 'First', holders: 50, points: 3, grade: 1, secret: false, category: 'misc' },
      { key: '2', name: 'Second', holders: 1, points: 5, grade: 2, secret: true, category: 'misc' },
    ],
    title: [
      { key: 'huntsman', name: 'Huntsman', female: 'Huntress', permanent: false, description: 'Unlocked all Mammal Bestiary entries.' },
      { key: 'trolltrasher', name: 'Trolltrasher', permanent: false, description: 'Reached level 50.' },
      { key: 'bosshunter', name: 'Boss Hunter', permanent: true, description: 'Unlocked 10 or more Bane bosses.' },
      { key: 'masterofsouls', name: 'Master of Souls', permanent: true, description: 'Unlock the Animus Mastery of all Bestiary creatures.' },
      { key: 'bigspender', name: 'Big Spender', permanent: true, description: 'Unlocked the full Golden Outfit.' },
    ],
    quest: [
      { key: 'q1', name: 'Quest One', holders: 60, premium: false, level: null },
      { key: 'q2', name: 'Quest Two', holders: 2, premium: true, level: '100' },
    ],
    outfit: [
      { key: 'citizen', name: 'Citizen', holders: 100, addons: [40, 30, 20], male: 1, female: 2, type: null, default: true },
      { key: 'golden', name: 'Golden', holders: 3, addons: [2, 2, 1], male: 3, female: 4, type: null },
      { key: 'mage', name: 'Mage', holders: 10, addons: [0, 0, 0], male: 5, female: 6, type: null, addonRule: 'none' },
    ],
    mount: [{ key: 'horse', name: 'Horse', holders: 30, ids: [] }],
    charm: [
      { key: 'curse', name: 'Curse', type: 'Major', costs: [360, 540, 1800] },
      { key: 'gut', name: 'Gut', type: 'Minor', costs: [100, 150, 225] },
    ],
    population: { achievement: 100, bestiary: 100, bosstiary: 100, quest: 100, outfit: 100, mount: 100 },
    // Counts per category, in SAMPLE_PARTS order (achievements, charm, boss, animus, outfits, mounts, quests, titles).
    countSample: [
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 1, 1, 0, 0, 0, 0, 0],
      [0, 2, 2, 0, 0, 0, 0, 0],
      [0, 3, 0, 0, 0, 0, 0, 0],
    ],
  } as unknown as SiteCatalog
  const index = {} as Catalog['index']
  for (const m of ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount'] as const)
    (index as Record<string, Map<string, unknown>>)[m] = new Map((raw[m] as { key: string }[]).map((e) => [e.key, e]))
  return { ...raw, title: raw.title!, titleIndex: new Map(raw.title!.map((t) => [t.key, t])), index, byName: {} as Catalog['byName'] }
}

function character(patch: Partial<Character> = {}): Character {
  return {
    id: 'x',
    name: 'Tester',
    world: 'Antica',
    vocation: 'Knight',
    level: 60,
    sex: 'female',
    source: { kind: 'manual' },
    achievement: [],
    bestiary: [],
    bosstiary: [],
    quest: [],
    mount: [],
    outfit: {},
    createdAt: '',
    updatedAt: '',
    ...patch,
  }
}

describe('completion', () => {
  const cat = catalog()

  test('maxima count entries, one per category item', () => {
    expect(maxParts(cat)).toEqual({
      achievements: 2,
      charm: 3,
      boss: 2,
      animus: 3,
      echo: 3,
      outfits: 3,
      mounts: 1,
      quests: 2,
      titles: 5,
    })
  })

  test('only completed bestiary entries and mastered bosses count; points sit beside them', () => {
    const c = character({
      bestiary: ['rat', 'wolf'],
      bosstiary: ['zug', 'ferumbras'],
      steps: { bestiary: { rat: 4, wolf: 2 }, bosstiary: { zug: 2, ferumbras: 0 } },
      achievement: ['1'],
      title: ['trolltrasher', 'unknown'],
      echo: ['wolf'],
    })
    const r = completionOf(cat, c)
    expect(r.have).toEqual({ achievements: 1, charm: 1, boss: 0, animus: 0, echo: 1, outfits: 0, mounts: 0, quests: 0, titles: 1 })
    expect(r.counts).toMatchObject({ bestiary: 1, bosses: 2, bossesMastered: 0, titles: 1 })
    expect(r.points).toEqual({
      charm: { have: 1, max: 66 },
      echo: { have: 5, max: 16 },
      boss: { have: 20, max: 150 },
      achievements: { have: 3, max: 8 },
    })
    // Tibia Draptor: each category to a whole percent (50, 33, 0, 0, 33, 0, 0, 0, 20), then the
    // average of the nine (15.1) rounded again.
    expect(r.ratio).toBe(0.15)
    expect(r.exact).toBeCloseTo((1 / 2 + 1 / 3 + 1 / 3 + 1 / 5) / 9, 9)
    // GuildStats: (charm + boss + achievement points × 10 + titles × 100) ÷ the same maxima.
    expect(r.guildstats).toBeCloseTo((6 + 20 + 30 + 100) / (82 + 150 + 80 + 500), 6)
    // Echo Wardens left out on both sides: 12.9% beats the empty sample, 10.4% and 12.5%.
    expect(r.percentile).toBe(75)
  })

  test('collection parts: quests, complete outfits, mounts, animus', () => {
    const c = character({ quest: ['q1'], outfit: { citizen: 1, golden: 0, mage: 0 }, mount: ['horse'], animus: ['wolf', 'panther'] })
    const r = completionOf(cat, c)
    // Only Mage is complete: it has no addons. Citizen needs its second addon, Golden both.
    expect(r.have).toMatchObject({ quests: 1, outfits: 1, mounts: 1, animus: 2 })
    expect(r.counts).toMatchObject({ outfits: 3, outfitsComplete: 1, animus: 2 })
  })

  test('left-out categories drop out of the average and the percentile', () => {
    const c = character({ bestiary: ['rat'], steps: { bestiary: { rat: 4 } }, bosstiary: ['zug'] })
    const withBoss = completionOf(cat, { ...c, steps: { bestiary: { rat: 4 }, bosstiary: { zug: 3 } } }, ['charm', 'boss'])
    expect(withBoss.parts).toEqual(['charm', 'boss'])
    // 33% and 50%: 41.5, rounded to 42.
    expect(withBoss.ratio).toBe(0.42)
    // Only the bestiary: 1 creature beats the one sample with none.
    expect(completionOf(cat, c, ['charm']).percentile).toBe(25)
    // An empty selection counts everything.
    expect(completionOf(cat, c, []).parts.length).toBe(9)
  })

  test('every counted category weighs the same', () => {
    const c = character({ quest: ['q1', 'q2'], mount: ['horse'] })
    expect(completionOf(cat, c, ['quests', 'mounts', 'outfits']).ratio).toBe(0.67)
    expect(completionOf(cat, c, ['quests', 'mounts']).ratio).toBe(1)
    // Level 60 proves 1 of 5 titles.
    expect(completionOf(cat, c, ['quests', 'achievements', 'titles']).ratio).toBe(0.4)
  })

  test('Echo Wardens are their own category', () => {
    const c = character({ bestiary: ['rat'], steps: { bestiary: { rat: 4 } }, echo: ['wolf'] })
    const all = completionOf(cat, c)
    expect([all.have.charm, all.max.charm, all.have.echo, all.max.echo]).toEqual([1, 3, 1, 3])
    // Titles and GuildStats go by every charm point earned, whatever counts.
    const noEcho = completionOf(cat, c, ['charm'])
    expect(noEcho.charmPoints).toBe(6)
    expect(noEcho.guildstats).toBeCloseTo(all.guildstats, 9)
    // The sample has no Echo Warden column, so counting only them leaves nothing to compare.
    const echoOnly = completionOf(cat, c, ['echo'])
    expect(echoOnly.parts).toEqual(['echo'])
    expect(echoOnly.percentile).toBeNull()
  })

  test('the free-account score counts only free entries, titles left out', () => {
    const free = catalog()
    const mark = <T extends { key: string }>(list: T[], keys: string[]) =>
      list.map((e) => (keys.includes(e.key) ? Object.assign(e, { free: true as const }) : e))
    mark(free.quest, ['q1'])
    mark(free.bestiary, ['rat'])
    const r = completionOf(free, character({ quest: ['q1', 'q2'], bestiary: ['rat'], steps: { bestiary: { rat: 4 } } }), ['quests', 'charm', 'titles'])
    expect(r.free.max).toMatchObject({ quests: 1, charm: 1, titles: 0 })
    expect(r.free.have).toMatchObject({ quests: 1, charm: 1, titles: 0 })
    // Titles have no maximum, so they drop out: 100% of the rest.
    expect(r.free.ratio).toBe(1)
  })

  test('outfit plan lists what each outfit still needs', () => {
    const plan = outfitPlan(cat, character({ outfit: { golden: 1 } }))
    expect(plan.map((i) => [i.key, i.effort, i.gain])).toEqual([
      ['citizen', 'Both addons', 2],
      ['golden', 'Second addon', 1],
      ['mage', 'Outfit', 1],
    ])
  })

  test('tibia.com profile totals count when they are higher than the lists', () => {
    const c = character({ achievement: ['1'], title: ['huntsman'], profile: { achievementPoints: 7, titles: 2, checkedAt: '' } })
    const r = completionOf(cat, c)
    expect(r.points.achievements.have).toBe(7)
    expect(r.have.achievements).toBe(1)
    expect(r.have.titles).toBe(2)
    // Huntsman ticked, Trolltrasher proven by the level.
    expect(r.counts.titlesOwned).toBe(2)
    expect(r.fromProfile).toEqual({ achievements: true, titles: true })
    // An older profile never lowers what the lists prove.
    const behind = completionOf(cat, character({ achievement: ['1', '2'], profile: { achievementPoints: 3, titles: null, checkedAt: '' } }))
    expect(behind.points.achievements.have).toBe(8)
    expect(behind.fromProfile.achievements).toBe(false)
  })

  test('a recent tibia.com total wins even below the list (account-wide page, reset quests)', () => {
    const now = Date.parse('2026-12-05T12:00:00Z')
    const c = character({ achievement: ['1', '2'], profile: { achievementPoints: 6, titles: null, checkedAt: '2026-12-05T08:00:00Z' } })
    const r = completionOf(cat, c, undefined, false, now)
    expect(r.points.achievements.have).toBe(6)
    expect(r.fromProfile.achievements).toBe(true)
    // A day-old profile no longer lowers what the list proves.
    expect(completionOf(cat, c, undefined, false, now + 2 * 24 * 3600_000).points.achievements.have).toBe(8)
  })

  test('bestiary plan counts kills left from the step reached', () => {
    const c = character({ bestiary: ['wolf'], steps: { bestiary: { wolf: 2 } } })
    const wolf = bestiaryPlan(cat, c).find((i) => i.key === 'wolf')!
    expect(wolf.gain).toBe(15)
    expect(wolf.effort).toBe('≈ 250 kills')
    const panther = bestiaryPlan(cat, c).find((i) => i.key === 'panther')!
    expect(panther).toMatchObject({ gain: 50, effort: '5 kills · very rare spawn' })
  })

  test('boss plan points at the next step', () => {
    const c = character({ bosstiary: ['zug'], steps: { bosstiary: { zug: 1 } } })
    const plan = bossPlan(cat, c)
    expect(plan.find((i) => i.key === 'zug')).toMatchObject({ gain: 15, to: 2, effort: '75 kills' })
    expect(plan.find((i) => i.key === 'ferumbras')).toMatchObject({ gain: 10, to: 1 })
  })

  test('hunting areas group creatures by place', () => {
    const areas = huntingAreas(bestiaryPlan(cat, character()))
    expect(areas.map((a) => [a.place, a.items.length, a.gain])).toEqual([['Thais', 2, 16]])
  })

  test('proven titles come from the character data', () => {
    const c = character({ bestiary: ['rat', 'wolf'], steps: { bestiary: { rat: 4, wolf: 4 } } })
    expect(provenTitles(cat, c).sort()).toEqual(['huntsman', 'trolltrasher'])
    expect(titleName(cat.title[0]!, c)).toBe('Huntress')
    const collector = character({ animus: ['rat', 'wolf', 'panther'], outfit: { golden: 3 } })
    expect(provenTitles(cat, collector)).toEqual(expect.arrayContaining(['masterofsouls', 'bigspender']))
    expect(provenTitles(cat, character({ outfit: { golden: 1 } }))).not.toContain('bigspender')
  })

  test('quest, outfit, boss and map titles are inferred from character data', () => {
    const extraTitles = [
      { key: 'heroofbounac', name: 'Hero of Bounac', permanent: true, description: 'Battle of Bounac.' },
      { key: 'pensivewanderer', name: 'Pensive Wanderer', permanent: true, description: 'Merudri path.' },
      { key: 'royalbounaceanadvisor', name: 'Royal Bounacean Advisor', permanent: true, description: 'Court of Bounac.' },
      { key: 'timetraveller', name: 'Time Traveller', permanent: true, description: 'Anywhere in time.' },
      { key: 'dedicatedentrepreneur', name: 'Dedicated Entrepreneur', permanent: false, description: 'Explored 50% of all the map areas.' },
      { key: 'globetrotter', name: 'Globetrotter', permanent: false, description: 'Explored all map areas.' },
    ]
    const inferCat: Catalog = {
      ...cat,
      bosstiary: [
        ...cat.bosstiary,
        { key: 'drume', name: 'Drume', holders: 2, class: 'Archfoe' },
        { key: 'lordretro', name: 'Lord Retro', holders: 1, class: 'Archfoe' },
      ],
      outfit: [
        ...cat.outfit,
        { key: 'royal_bounacean_advisor', name: 'Royal Bounacean Advisor', holders: 5, addons: [1, 1, 1], male: 7, female: 8, type: null },
        { key: 'discoverer', name: 'Discoverer', holders: 4, addons: [2, 1, 1], male: 9, female: 10, type: null },
      ],
      title: [...cat.title, ...extraTitles],
      titleIndex: new Map([...cat.title, ...extraTitles].map((t) => [t.key, t])),
      index: {
        ...cat.index,
        bosstiary: new Map([
          ...cat.index.bosstiary,
          ['drume', { key: 'drume', name: 'Drume', holders: 2, class: 'Archfoe' }],
          ['lordretro', { key: 'lordretro', name: 'Lord Retro', holders: 1, class: 'Archfoe' }],
        ]),
        outfit: new Map([
          ...cat.index.outfit,
          ['royal_bounacean_advisor', { key: 'royal_bounacean_advisor', name: 'Royal Bounacean Advisor', holders: 5, addons: [1, 1, 1], male: 7, female: 8, type: null }],
          ['discoverer', { key: 'discoverer', name: 'Discoverer', holders: 4, addons: [2, 1, 1], male: 9, female: 10, type: null }],
        ]),
      },
    }
    expect(provenTitles(inferCat, character({ bosstiary: ['drume'], steps: { bosstiary: { drume: 0 } } }))).toContain('heroofbounac')
    expect(provenTitles(inferCat, character({ bosstiary: ['lordretro'], steps: { bosstiary: { lordretro: 0 } } }))).toContain(
      'timetraveller',
    )
    expect(provenTitles(inferCat, character({ achievement: ['559'] }))).toContain('pensivewanderer')
    expect(provenTitles(inferCat, character({ quest: ['the_way_of_the_monk'] }))).toContain('pensivewanderer')
    expect(provenTitles(inferCat, character({ outfit: { royal_bounacean_advisor: 0 } }))).toContain('royalbounaceanadvisor')
    // Discoverer / Measuring the World stay after a map expansion; temporary map titles need live %.
    expect(provenTitles(inferCat, character({ outfit: { discoverer: 3 }, achievement: ['470', '539'] }))).not.toContain(
      'dedicatedentrepreneur',
    )
    expect(provenTitles(inferCat, character({ outfit: { discoverer: 3 }, achievement: ['470', '539'] }))).not.toContain(
      'globetrotter',
    )
    expect(provenTitles(inferCat, character({ mapAreas: 10, mapAreaTotal: 20 }))).toContain('dedicatedentrepreneur')
    expect(provenTitles(inferCat, character({ mapAreas: 10, mapAreaTotal: 20 }))).not.toContain('globetrotter')
    expect(provenTitles(inferCat, character({ mapAreas: 20, mapAreaTotal: 20 }))).toContain('globetrotter')
    expect(provenTitles(inferCat, character({ mapAreas: 20, mapAreaTotal: 22 }))).not.toContain('globetrotter')
    expect(provenTitles(inferCat, character({ mapAreas: 10, mapAreaTotal: 22 }))).not.toContain('dedicatedentrepreneur')
    expect(provenTitles(inferCat, character({ mapAreas: 20 }))).not.toContain('globetrotter')
  })

  test('boss titles count mastery, not a listed kill', () => {
    const banes = Array.from({ length: 10 }, (_, i) => ({ key: `bane${i}`, name: `Bane ${i}`, holders: 1, class: 'Bane' }))
    const bossCat = {
      ...cat,
      bosstiary: [...banes, cat.bosstiary.find((b) => b.key === 'ferumbras')!],
      title: [
        ...cat.title,
        { key: 'bossslayer', name: 'Boss Slayer', permanent: false, description: 'Unlocked all Bane bosses.' },
        { key: 'bossexecutioner', name: 'Boss Executioner', permanent: false, description: 'Unlocked all bosses.' },
      ],
    }
    const keys = banes.map((b) => b.key)
    const at = (step: number) => character({ bosstiary: keys, steps: { bosstiary: Object.fromEntries(keys.map((k) => [k, step])) } })
    expect(provenTitles(bossCat, at(2))).not.toContain('bosshunter')
    const mastered = provenTitles(bossCat, at(3))
    expect(mastered).toEqual(expect.arrayContaining(['bosshunter', 'bossslayer']))
    expect(mastered).not.toContain('bossexecutioner')
    const all = character({
      bosstiary: [...keys, 'ferumbras'],
      steps: { bosstiary: { ...Object.fromEntries(keys.map((k) => [k, 3])), ferumbras: 3 } },
    })
    expect(provenTitles(bossCat, all)).toContain('bossexecutioner')
    const nine = character({
      bosstiary: keys,
      steps: { bosstiary: { ...Object.fromEntries(keys.map((k) => [k, 3])), bane0: 1 } },
    })
    expect(provenTitles(bossCat, nine)).not.toContain('bosshunter')
    expect(provenTitles(bossCat, nine)).not.toContain('bossslayer')
  })

  test('proven titles count without a tick, unless taken off', () => {
    const c = character({ bestiary: ['rat', 'wolf'], steps: { bestiary: { rat: 4, wolf: 4 } } })
    expect([...ownedTitles(cat, c)].sort()).toEqual(['huntsman', 'trolltrasher'])
    const r = completionOf(cat, c)
    expect(r.have.titles).toBe(2)
    expect(r.counts.titlesFromData).toBe(2)
    expect(titlePlan(cat, c, r).map((i) => i.key)).not.toContain('huntsman')
    const off = character({ ...c, titleOff: ['huntsman'] })
    expect([...ownedTitles(cat, off)]).toEqual(['trolltrasher'])
    expect(completionOf(cat, off).have.titles).toBe(1)
    // A title the data stops proving goes away (it was never stored).
    expect(ownedTitles(cat, character({ bestiary: ['rat'], steps: { bestiary: { rat: 4 } } })).has('huntsman')).toBe(false)
  })
})

describe('Echo Wardens, charm corrections and out-of-reach outfits', () => {
  test('a creature that cannot be an Echo Warden gives no echo points and leaves the maximum', () => {
    const cat = catalog()
    const before = maxParts(cat).echo
    const wolf = cat.index.bestiary.get('wolf')!
    const noEcho = { ...cat, bestiary: cat.bestiary.map((b) => (b.key === 'wolf' ? { ...wolf, noEcho: true as const } : b)) }
    noEcho.index = { ...cat.index, bestiary: new Map(noEcho.bestiary.map((b) => [b.key, b])) }
    expect(maxParts(noEcho).echo).toBe(before - 1)
    const c = character({ echo: ['wolf'] })
    expect(completionOf(noEcho, c).have.echo).toBe(0)
    expect(completionOf(cat, c).have.echo).toBe(1)
  })

  test("an unobtainable outfit leaves the maximum, less what's held of it", () => {
    const cat = catalog()
    const full = completionOf(cat, character()).max.outfits
    const golden = completionOf(cat, character({ unobtainable: ['golden'] })).max.outfits
    expect(golden).toBeLessThan(full)
    // A completed one stays in the maximum.
    const held = completionOf(cat, character({ unobtainable: ['golden'], outfit: { golden: 3 } }))
    expect(held.max.outfits).toBe(full)
    expect(outfitPlan(cat, character({ unobtainable: ['golden'] })).some((p) => p.key === 'golden')).toBe(false)
  })
})

describe('charm budget', () => {
  test('major stages cost charm points and give Minor Charm Echoes; promotion adds 100', () => {
    const cat = catalog()
    // Wolf (Easy) done: 15 points.
    const c = character({ bestiary: ['wolf'], steps: { bestiary: { wolf: 4 } }, charms: { curse: 2, gut: 1 }, promoted: true })
    const b = charmBudget(cat, c)
    expect(b.points).toMatchObject({ earned: 15, spent: 900, available: -885 })
    // Curse II: 50 + 100, promotion 100; Gut I costs 100.
    expect(b.echoes).toMatchObject({ earned: 250, spent: 100, available: 150, max: 450 })
    const curse = b.charms.find((r) => r.charm.key === 'curse')!
    expect(curse).toMatchObject({ stage: 2, next: 1800, affordable: false })
    expect(b.charms.find((r) => r.charm.key === 'gut')).toMatchObject({ stage: 1, next: 150, affordable: true })
  })
})
