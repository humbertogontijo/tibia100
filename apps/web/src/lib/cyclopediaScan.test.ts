import { describe, expect, test } from 'bun:test'
import { normalizeLookup, type Catalog } from '../data/catalog'
import { testCatalog } from '../data/catalog.fixtures'
import { unzlibSync } from 'fflate'
import { alignCells, bossFromCaption, bossStars, captionQuality, captionFits, cornerBadge, detailBadges, findBar, spriteGrid, killsFitStep, killsRangeFromBar, matchName, scanPage, spriteFrame, stepFromBar, stepFromLabel, type OcrWord, type Pixels } from './cyclopediaScan'
import { AQUATIC, AQUATIC_WORDS, AQUATIC_WORDS_NO_TAB, BADGE_CELLS } from './cyclopediaScan.fixtures'
import { BAR_FIXTURES } from './barKills.fixtures'
import { AQUATIC_PAGE } from './cyclopediaScan.page.fixture'

const FROGS: [string, number, string][] = [
  ['Toad', 262, 'Easy'],
  ['Green Frog', 267, 'Trivial'],
  ['Azure Frog', 268, 'Trivial'],
  ['Coral Frog', 269, 'Trivial'],
  ['Crimson Frog', 270, 'Trivial'],
  ['Orchid Frog', 271, 'Trivial'],
  ['Infernal Frog', 563, 'Medium'],
  ['Filth Toad', 735, 'Easy'],
  ['Bog Frog', 738, 'Trivial'],
  ['Salamander', 913, 'Easy'],
  ['Makara', 2262, 'Hard'],
]

function catalog(monsters: [string, number, string][] = FROGS, cls = 'Amphibic'): Catalog {
  const raw = {
    bestiary: monsters.map(([name, gid, difficulty]) => ({ key: normalizeLookup(name), name, gid, difficulty, class: cls, holders: 1 })),
    bosstiary: [
      { key: 'abyssador', name: 'Abyssador', class: 'Archfoe', holders: 1 },
      { key: 'anmothra', name: 'Anmothra', class: 'Nemesis', holders: 1 },
      { key: 'amenef', name: 'Amenef', class: 'Archfoe', holders: 1 },
    ],
    achievement: [],
    quest: [],
    outfit: [],
    mount: [],
    title: [],
  }
  return testCatalog(raw)
}

/** A dark grey canvas, the Cyclopedia's background. */
function canvas(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set([70, 70, 70, 255], i * 4)
  return { width, height, data }
}

function paint(img: Pixels, x0: number, y0: number, w: number, h: number, rgb: [number, number, number]) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) img.data.set([...rgb, 255], (y * img.width + x) * 4)
}

/** A three-segment kill bar like the client's, filled `fill` of the way. */
function bar(img: Pixels, x0: number, y0: number, width: number, fill: number) {
  paint(img, x0, y0, width, 10, [30, 30, 30])
  paint(img, x0, y0 + 1, Math.round(width * fill), 8, [0, 170, 0])
  for (const at of [1 / 3, 2 / 3]) paint(img, x0 + Math.round(width * at), y0, 1, 10, [70, 70, 70])
  // A card's edge a little to the right, which isn't part of the bar.
  paint(img, x0 + width + 6, y0 - 4, 1, 18, [40, 40, 40])
}

function fixturePixels(f: { width: number; height: number; rgb: string }): Pixels {
  const rgb = unzlibSync(Uint8Array.from(atob(f.rgb), (ch) => ch.charCodeAt(0)))
  const img = canvas(f.width, f.height)
  for (let i = 0; i < f.width * f.height; i++) img.data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4)
  return img
}

/** Recorded Tesseract output for a Bestiary class page (Amphibic): [text, confidence, x0, y0, x1, y1]. */
const CLASS_PAGE: OcrWord[] = ([["70",60,191,5,198,10],["4",54,332,5,337,14],["ve",55,9,7,28,17],["Bestiary",80,95,13,133,21],["=",46,241,8,255,17],["4",54,310,18,312,27],["Toad",96,47,39,68,46],["Green",96,133,40,160,46],["Frog",96,164,40,184,47],["Azure",95,235,40,261,46],["Frog",96,265,40,285,47],["Coral",96,338,39,361,46],["Frog",96,364,40,385,48],["Crimson",96,431,40,469,46],["Frog",96,473,40,494,47],["Al",80,56,74,62,83],["2/3",95,46,106,68,115],["1/3",85,149,106,170,115],["1/3",95,250,106,271,115],["1/3",96,351,106,372,115],["1/3",90,453,106,474,115],["Orchid",94,30,135,60,142],["Frog",96,64,135,84,143],["Unknown",96,136,135,180,142],["Filth",96,237,135,257,142],["Toad",97,261,135,282,142],["Bog",97,341,136,358,143],["Frog",97,361,135,381,143],["Salamander",96,435,135,491,142],["ha",48,255,164,266,180],["1/3",95,47,202,68,211],["1/3",95,250,202,271,211],["Makara",96,40,231,74,238],["rch",95,501,341,511,346],["—_—",48,124,356,156,357],["—",48,203,356,216,357],["171",69,261,339,281,348],["——",42,345,356,364,357],["Type",97,368,340,390,348],["to",96,394,341,403,346],["search",96,407,340,437,346],["—",43,402,357,406,357],["—",70,424,356,437,357],["—-",73,498,356,511,357],["Back",87,455,369,509,375],["|",58,480,367,485,378],["8,31",95,47,369,65,380],["2,497a",44,67,369,101,380],["637",42,135,369,156,380],["|",74,204,366,207,380],["200",97,252,369,269,375],["||",48,308,366,315,380],["Bestiary",88,317,364,347,377],["Tracker",97,351,364,378,377]] as [string, number, number, number, number, number][]).map(([text, conf, x0, y0, x1, y1]) => ({ text, conf, x0, y0, x1, y1 }))

describe('bestiary class page', () => {
  test('reads each stage, the green checks, and places Unknown by race order', () => {
    const img = canvas(520, 390)
    // Green checks under Bog Frog, Salamander and Makara.
    for (const [x, y] of [[357, 208], [459, 208], [53, 303]] as const) paint(img, x, y, 10, 8, [40, 200, 40])
    const page = scanPage(catalog(), CLASS_PAGE, img)
    expect(page.kind).toBe('bestiaryClass')
    const steps = Object.fromEntries(page.findings.map((f) => [f.name, f.step]))
    expect(steps).toEqual({
      Toad: 3,
      'Green Frog': 2,
      'Azure Frog': 2,
      'Coral Frog': 2,
      'Crimson Frog': 2,
      'Orchid Frog': 2,
      'Filth Toad': 2,
      'Bog Frog': 4,
      Salamander: 4,
      Makara: 4,
    })
    // "Unknown" (Infernal Frog, never killed) isn't reported.
    expect(page.skipped).toEqual([])
  })
})

describe('kill bars', () => {
  test('the filled part gives the step; a card edge beside the bar is ignored', () => {
    const img = canvas(200, 40)
    bar(img, 10, 15, 110, 1)
    const full = findBar(img, { x0: 4, y0: 5, x1: 130, y1: 35 })!
    expect(stepFromBar('bosstiary', full)).toBe(3)
    expect(stepFromBar('bestiary', full)).toBe(4)
    const img2 = canvas(200, 40)
    bar(img2, 10, 15, 110, 0.4)
    expect(stepFromBar('bosstiary', findBar(img2, { x0: 4, y0: 5, x1: 130, y1: 35 })!)).toBe(1)
    const img3 = canvas(200, 40)
    bar(img3, 10, 15, 110, 0.03)
    expect(stepFromBar('bosstiary', findBar(img3, { x0: 4, y0: 5, x1: 130, y1: 35 })!)).toBe(0)
  })

  test('an orange bar is never complete, however full its last segment looks', () => {
    const img = canvas(200, 40)
    bar(img, 10, 15, 110, 1)
    paint(img, 11, 16, 108, 8, [200, 130, 0])
    const b = findBar(img, { x0: 4, y0: 5, x1: 130, y1: 35 })!
    expect(b.complete).toBe(false)
    expect(stepFromBar('bosstiary', b)).toBe(2)
  })

  // What each real bar shows: its step, and whether it's drawn green (complete).
  const REAL: Record<string, [metric: 'bestiary' | 'bosstiary', step: number, complete: boolean]> = {
    Abyssador: ['bosstiary', 3, true],
    Ahau: ['bosstiary', 3, true],
    Alptramun: ['bosstiary', 3, true],
    Amenef: ['bosstiary', 0, false],
    Anmothra: ['bosstiary', 1, false],
    Annihilon: ['bosstiary', 0, false],
    Anomaly: ['bosstiary', 3, true],
    Arthei: ['bosstiary', 0, false],
    Toad: ['bestiary', 3, false],
  }
  for (const f of BAR_FIXTURES)
    test(`${f.name}'s real bar: segments, colour and step`, () => {
      const [metric, step, complete] = REAL[f.name]!
      const b = findBar(fixturePixels(f), { x0: 0, y0: 0, x1: f.width - 1, y1: f.height - 1 })!
      expect(b.complete).toBe(complete)
      expect(stepFromBar(metric, b)).toBe(step)
    })

  test("a real bar's partial segment bounds its kills", () => {
    const c = catalog()
    for (const [name, key, metric] of [['Amenef', 'amenef', 'bosstiary'], ['Anmothra', 'anmothra', 'bosstiary'], ['Toad', 'toad', 'bestiary']] as const) {
      const f = BAR_FIXTURES.find((x) => x.name === name)!
      const b = findBar(fixturePixels(f), { x0: 0, y0: 0, x1: f.width - 1, y1: f.height - 1 })!
      const [lo, hi] = killsRangeFromBar(c, metric, key, b)!
      expect(f.kills).toBeGreaterThanOrEqual(lo)
      expect(f.kills).toBeLessThanOrEqual(hi)
      // Tight enough to tell a misread digit apart.
      expect(hi - lo).toBeLessThan(metric === 'bestiary' ? 60 : 3)
    }
  })

  test('the stars under a Bosstiary card give its stage', () => {
    for (const lit of [1, 2, 3]) {
      const img = canvas(200, 50)
      bar(img, 10, 10, 114, lit === 3 ? 1 : lit / 3 + 0.1)
      // One, two and three 9x10 stars centred under each third: lit ones bright, the rest near black.
      for (let i = 0; i < 3; i++)
        for (let k = 0; k <= i; k++) {
          const x = 10 + 38 * i + 19 - ((i + 1) * 11) / 2 + k * 11
          paint(img, Math.round(x), 22, 9, 10, [20, 20, 20])
          if (i < lit) paint(img, Math.round(x) + 2, 24, 5, 6, [208, 160, 100])
        }
      expect(bossStars(img, findBar(img, { x0: 4, y0: 5, x1: 130, y1: 20 })!)).toBe(lit)
    }
    const dark = canvas(200, 50)
    bar(dark, 10, 10, 114, 0.1)
    expect(bossStars(dark, findBar(dark, { x0: 4, y0: 5, x1: 130, y1: 20 })!)).toBeNull()
  })

  test("a monster page's badges, placed from its kill bar", () => {
    // At full size: bar 190 wide at x 150 (sprite 12..140), "Total Kills" letters at y 30.
    const label = { x0: 210, y0: 30, x1: 280, y1: 38 }
    const kb = { x0: 150, x1: 339, y0: 42, y1: 61 }
    const triangle = (img: Pixels, x0: number, y0: number, side: 'left' | 'right') => {
      for (let dy = 0; dy < 20; dy++)
        for (let dx = 0; dx < 20 - dy; dx++) paint(img, side === 'left' ? x0 + dx : x0 - dx, y0 + dy, 1, 1, [220, 120, 30])
    }
    const none = canvas(400, 120)
    expect(detailBadges(none, label, kb)).toEqual({ animus: false, echo: false })
    const both = canvas(400, 120)
    triangle(both, 9, 22, 'left')
    triangle(both, 139, 22, 'right')
    expect(detailBadges(both, label, kb)).toEqual({ animus: true, echo: true })
    const echo = canvas(400, 120)
    triangle(echo, 139, 22, 'right')
    // An orange blob where the sprite is isn't a badge.
    paint(echo, 40, 40, 60, 60, [220, 120, 30])
    expect(detailBadges(echo, label, kb)).toEqual({ animus: false, echo: true })
  })

  test('a read kill count must agree with the step', () => {
    const c = catalog()
    expect(killsFitStep(c, 'bestiary', 'toad', 3, 274)).toBe(true)
    expect(killsFitStep(c, 'bestiary', 'toad', 3, 24)).toBe(false)
    expect(killsFitStep(c, 'bosstiary', 'abyssador', 3, 172)).toBe(true)
  })
})

test('names survive small OCR slips', () => {
  const c = catalog()
  expect(matchName(c, 'bestiary', 'Salarnander')).toBe('salamander')
  expect(matchName(c, 'bestiary', 'Bog Frog')).toBe('bogfrog')
  expect(matchName(c, 'bestiary', 'LG')).toBeNull()
})

describe('bestiary class page: real screenshots', () => {
  test('cut-short captions land on their monster by the class order', () => {
    const words: OcrWord[] = AQUATIC_WORDS.map(([text, conf, x0, y0, x1, y1]) => ({ text, conf, x0, y0, x1, y1 }))
    const page = scanPage(catalog(AQUATIC, 'Aquatic'), words, canvas(520, 390))
    const steps = Object.fromEntries(page.findings.map((f) => [f.name, f.step]))
    expect(steps).toEqual({
      'Quara Predator': 1,
      'Quara Predator Scout': 1,
      'Quara Constrictor Scout': 1,
      'Quara Mantassin': 1,
      'Quara Mantassin Scout': 3,
      'Quara Hydromancer': 1,
      'Quara Hydromancer Scout': 2,
      'Quara Pincher': 1,
      'Quara Pincher Scout': 2,
      'Blood Crab': 3,
      'Deepsea Blood Crab': 1,
      'Deepling Scout': 3,
    })
    // OCR missed these labels (and the blank canvas has no green check for Crab): read again.
    expect(page.pendingSteps!.map((p) => p.finding.name).sort()).toEqual(['Crab', 'Crustacea Gigantica', 'Quara Constrictor'])
    expect(page.skipped).toEqual([])
  })

  test('the "Bestiary Tracker" button is not mistaken for the tab bar', () => {
    const words: OcrWord[] = AQUATIC_WORDS_NO_TAB.map(([text, conf, x0, y0, x1, y1]) => ({ text, conf, x0, y0, x1, y1 }))
    const page = scanPage(catalog(AQUATIC, 'Aquatic'), words, canvas(518, 387))
    const steps = Object.fromEntries(page.findings.map((f) => [f.name, f.step]))
    expect(steps).toEqual({
      'Quara Predator': 1,
      'Quara Predator Scout': 1,
      'Quara Constrictor': 1,
      'Quara Constrictor Scout': 1,
      'Quara Mantassin': 1,
      'Quara Mantassin Scout': 3,
      'Quara Hydromancer': 1,
      'Quara Hydromancer Scout': 2,
      'Quara Pincher': 1,
      'Quara Pincher Scout': 2,
      'Blood Crab': 3,
      'Deepsea Blood Crab': 1,
      'Deepling Scout': 3,
    })
    // Crab's check is a green pixel test (none on a blank canvas); a gem covers Crustacea's label.
    expect(page.pendingSteps!.map((p) => p.finding.name).sort()).toEqual(['Crab', 'Crustacea Gigantica'])
  })

  test("a real page's grid: found from its sprite buttons, read cell by cell", () => {
    const img = fixturePixels(AQUATIC_PAGE)
    const grid = spriteGrid(img)!
    expect(grid.buttons.map((b) => b.slot)).toEqual([...Array(15).keys()])
    expect(grid.s).toBeCloseTo(0.764, 2)
    const words: OcrWord[] = AQUATIC_WORDS_NO_TAB.map(([text, conf, x0, y0, x1, y1]) => ({ text, conf, x0, y0, x1, y1 }))
    const page = scanPage(catalog(AQUATIC, 'Aquatic'), words, img)
    const steps = Object.fromEntries(page.findings.map((f) => [f.name, f.step]))
    expect(steps).toEqual({
      Crab: 4,
      'Quara Predator': 1,
      'Quara Predator Scout': 1,
      'Quara Constrictor': 1,
      'Quara Constrictor Scout': 1,
      'Quara Mantassin': 1,
      'Quara Mantassin Scout': 3,
      'Quara Hydromancer': 1,
      'Quara Hydromancer Scout': 2,
      'Quara Pincher': 1,
      'Quara Pincher Scout': 2,
      'Blood Crab': 3,
      'Deepsea Blood Crab': 1,
      'Deepling Scout': 3,
    })
    expect(page.findings.filter((f) => f.animus || f.echo).map((f) => f.name)).toEqual(['Quara Mantassin'])
    // A gem covers Crustacea Gigantica's label: read again.
    expect(page.pendingSteps!.map((p) => p.finding.name)).toEqual(['Crustacea Gigantica'])
    expect(page.skipped).toEqual([])
  })

  /** The real Aquatic page's readings (see the test above). */
  const AQUATIC_STEPS = {
    Crab: 4,
    'Quara Predator': 1,
    'Quara Predator Scout': 1,
    'Quara Constrictor': 1,
    'Quara Constrictor Scout': 1,
    'Quara Mantassin': 1,
    'Quara Mantassin Scout': 3,
    'Quara Hydromancer': 1,
    'Quara Hydromancer Scout': 2,
    'Quara Pincher': 1,
    'Quara Pincher Scout': 2,
    'Blood Crab': 3,
    'Deepsea Blood Crab': 1,
    'Deepling Scout': 3,
  }
  const aquaticWords = (): OcrWord[] => AQUATIC_WORDS_NO_TAB.map(([text, conf, x0, y0, x1, y1]) => ({ text, conf, x0, y0, x1, y1 }))
  /** Aquatic with one more monster filed between Quara Predator Scout (238) and Quara Constrictor (239). */
  const aquaticWith = (name: string) => catalog([...AQUATIC, [name, 238.5, 'Easy']], 'Aquatic')

  test("a catalog order a monster off the game's still reads every caption", () => {
    const page = scanPage(aquaticWith('Gore Crab'), aquaticWords(), fixturePixels(AQUATIC_PAGE))
    expect(Object.fromEntries(page.findings.map((f) => [f.name, f.step]))).toEqual(AQUATIC_STEPS)
    expect(page.skipped).toEqual([])
  })

  test("a caption missing its last words stays its cell's monster, not its neighbour's name", () => {
    // "Quara Pincher Sc.." read as "Quara Pincher", the name of the cell before it (like "Orc" for
    // "Orc Warlord", with Orc two cells on).
    const words = aquaticWords().filter((w) => w.text !== 'Sc..')
    const page = scanPage(catalog(AQUATIC, 'Aquatic'), words, fixturePixels(AQUATIC_PAGE))
    expect(Object.fromEntries(page.findings.map((f) => [f.name, f.step]))).toEqual(AQUATIC_STEPS)
    expect(page.skipped).toEqual([])
  })

  test('a caption missing its first words stays its cell\'s monster, even when the rest is another\'s name', () => {
    // "Deepsea Blood Crab" read as "Blood Crab", the name of the cell before it.
    const words = aquaticWords()
      .filter((w) => w.text !== 'Deepsea')
      .map((w) => (w.text === 'C...' ? { ...w, text: 'Crab' } : w))
    const page = scanPage(catalog(AQUATIC, 'Aquatic'), words, fixturePixels(AQUATIC_PAGE))
    expect(Object.fromEntries(page.findings.map((f) => [f.name, f.step]))).toEqual(AQUATIC_STEPS)
    expect(page.skipped).toEqual([])
    expect(captionQuality('Burster Spectre', 'B Spectre')).toBe(1)
    expect(captionQuality('Frost Dragon', 'Dragon')).toBe(1)
    expect(captionQuality('Frost Dragon', 'Hydra')).toBe(0)
  })

  test("a button whose edge a badge breaks is placed by the grid, and its cell read", () => {
    const img = fixturePixels(AQUATIC_PAGE)
    const b = spriteGrid(img)!.buttons[6]!
    // A badge over the button's top-left corner.
    for (let x = b.x0; x < b.x0 + 14; x++)
      for (let y = b.y - 2; y < b.y + 3; y++) img.data.set([200, 120, 20], (y * img.width + x) * 4)
    expect(spriteGrid(img)!.buttons.some((x) => x.slot === 6)).toBe(false)
    const page = scanPage(catalog(AQUATIC, 'Aquatic'), aquaticWords(), img)
    expect(Object.fromEntries(page.findings.map((f) => [f.name, f.step]))).toEqual(AQUATIC_STEPS)
  })

  test("a boss card's caption names its boss, garbled, cut or missing words", () => {
    const bosses = ['Ferumbras', 'Izcandar Champion of Summer', 'Izcandar Champion of Winter', 'Lizard Gate Guardian', 'Malofur Mangrinder', "Tentugly's Head", 'Ayana the Crimson Curse']
    const cat = testCatalog({
      bestiary: [],
      bosstiary: bosses.map((name) => ({ key: normalizeLookup(name), name, class: 'Archfoe', holders: 1 })),
      achievement: [],
      quest: [],
      outfit: [],
      mount: [],
      title: [],
    })
    const name = (caption: string, after: string | null = null) => {
      const key = bossFromCaption(cat, caption, after)
      return key ? cat.index.bosstiary.get(key)!.name : null
    }
    expect(name('The Crimson Cu...')).toBe('Ayana the Crimson Curse')
    expect(name('Tentugly')).toBe("Tentugly's Head")
    expect(name('Near Gate Guardian')).toBe('Lizard Gate Guardian')
    expect(name('Lala ltl Mangrinder')).toBe('Malofur Mangrinder')
    // Cut alike by the client: the cards are alphabetical.
    expect(name('Izcandar Champion Of...', 'Herald of Fire')).toBe('Izcandar Champion of Summer')
    expect(name('Izcandar Champion Of...', 'Izcandar Champion of Summer')).toBe('Izcandar Champion of Winter')
    // A boss the catalog lacks isn't taken for one whose name it ends with.
    expect(name('Ascending Ferumbras')).toBeNull()
  })

  test('cells take rising places in the class order, skipping a monster the game lists elsewhere', () => {
    const names = ['Orc Warlord', 'Orc Rider', 'Orc', 'Gore Horn', 'Orc Shaman', 'Orc Warrior']
    // "Orc" for Orc Warlord; Gore Horn isn't on the game's page.
    expect(alignCells(['Orc', 'Orc Rider', 'Orc', 'Orc Shaman', null], [0, 1, 2, 3, 4], names)).toEqual([0, 1, 2, 4, 5])
    expect(alignCells([null, null], [0, 1], names)).toBeNull()
  })

  test('a caption fits its monster, whole or cut short', () => {
    expect(captionFits('Quara Pincher Scout', 'Quara Pincher Sc..')).toBe(true)
    expect(captionFits('Quara Pincher', 'Quara Pincher Sc..')).toBe(false)
    expect(captionFits('Deepsea Blood Crab', 'Deepseca Blood C')).toBe(true)
    expect(captionFits('Quara Constrictor', 'Quara Constnctor')).toBe(true)
  })

  test('a missed label read again', () => {
    expect(stepFromLabel('0/3')).toBe(1)
    expect(stepFromLabel('1 / 3\n')).toBe(2)
    expect(stepFromLabel('173')).toBe(2)
    expect(stepFromLabel('2')).toBe(null)
    expect(stepFromLabel('?')).toBe(null)
  })

  for (const c of BADGE_CELLS)
    test(`badges on ${c.name}'s sprite`, () => {
      const rgb = unzlibSync(Uint8Array.from(atob(c.rgb), (ch) => ch.charCodeAt(0)))
      const img = canvas(c.width, c.height)
      for (let i = 0; i < c.width * c.height; i++) img.data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4)
      const frame = spriteFrame(img, c.caption, 101.5)
      expect(frame).not.toBeNull()
      expect([cornerBadge(img, frame!, 'left'), cornerBadge(img, frame!, 'right')]).toEqual([
        c.name === 'Quara Mantassin',
        c.name === 'Mitmah Scout',
      ])
    })
})
