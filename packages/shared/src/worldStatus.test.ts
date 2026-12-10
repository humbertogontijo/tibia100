import { describe, expect, test } from 'bun:test'
import { BOARD_LINES, GUIDE_ANSWERS, consoleLines, decodeShare, encodeShare, guideKeyword, matchBoard, matchGuide, mergeStatus, parseConsole, type WorldStatus } from './worldStatus'

// Times are the client's local clock; the tests read them in the machine's zone the same way.
const at = (h: number, m: number, s = 0, day = 10) => new Date(2026, 11, day, h, m, s)
const NOW = at(13, 20)
const SINCE = at(10, 0)

const NPC_PASTE = `13:01:05 Zero Curse [630]: hi
13:01:06 Talking to Guide Luke
13:01:07 Guide Luke: Hello there, Zero Curse and welcome to Thais! Would you like some information and a map guide?
13:01:12 Zero Curse [630]: hive
13:01:13 Guide Luke: The hives defences have fallen. Its armies are confused and in shambles. All structures are open for invaders. ...
13:01:13 Guide Luke: 20 actions have been taken against the Hive Born. This position will hold for a while.
13:01:15 Zero Curse [630]: horse
13:01:17 Guide Luke: The horse services near Thais and Venore are working normally.
13:01:23 Zero Curse [630]: horestis
13:01:24 Guide Luke: Horestis's body has been desecrated. By now, his curse has ended though. His minions are recovering slowly.
13:01:27 Zero Curse [630]: thornfire
13:01:28 Guide Luke: Countless firestarters are in their cells below Shadowthorn, but right now they are safely guarded.
13:01:30 Zero Curse [630]: deepling
13:01:31 Guide Luke: The creatures of the deep are currently hiding in the black waters beneath. If their god-king can be pleased with the treasures of the deep, a pathway may open to further venture into their area. ...
13:01:31 Guide Luke: 0 actions against the Deeplings have been taken. 200 actions are necessary to advance further into the deep.
13:01:36 Zero Curse [630]: sea serpent
13:01:37 Guide Luke: The Fire-Feathered Serpent dreams and the earth is bleeding lava.
13:01:49 Zero Curse [630]: swamp fever
13:01:50 Guide Luke: The swamp fever in Venore is currently under control, but medicine is direly needed to prevent the next outbreak.
13:01:56 Zero Curse [630]: twisted waters
13:01:57 Guide Luke: The great lake near Port Hope is clean.
13:02:00 Zero Curse [630]: overhunting
13:02:01 Guide Luke: There are white deer roaming the region near Ab'Dendriel. Don't slay too many of them, or they will leave the region.`

const BOARD_PASTE = `13:01:33 Orcs are attacking Carlin from the north-east!
13:03:57 Poachers are ravaging the wildlife north of the Green Claw Swamp. But the animals seem to fight back!
13:03:57 A hive infestation has been sighted south-west of Liberty Bay! An unnerving humming and buzzing is filling the air.
13:03:57 A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the northernmost coast!
13:03:57 Nomads travel the eternal sands of Ankrahmun's desert. There must be a camp somewhere.
13:03:57 Not again! Noodles has taken some royal freedom and left the castle, after him in the name of the king!
13:03:57 Oriental ships sighted! A trader for exotic creature products may currently be visiting Carlin, Ankrahmun or Liberty Bay.
13:03:57 Bibby Bloodbath and her crew are roaming the lands, destroying everything in their path.
13:03:57 Adventurers have told of a Spirit Gate in the Daramian mountains. Fight the restless undead!`

describe('data', () => {
  test('every board line and guide answer matches only itself', () => {
    for (const b of BOARD_LINES) expect(matchBoard(b.says)).toBe(b)
    for (const g of GUIDE_ANSWERS) for (const s of g.says) expect(matchGuide(s)?.change).toBe(g)
  })

  test('keywords as players type them', () => {
    expect(guideKeyword('horse')?.change).toBe('Horse Station')
    expect(guideKeyword('Horses')?.change).toBe('Horse Station')
    expect(guideKeyword('deepling')?.change).toBe('Deeplings')
    expect(guideKeyword('sea serpent')?.change).toBe('The Fire-Feathered Serpent')
    expect(guideKeyword("master's voice")?.change).toBe("Their Master's Voice")
    expect(guideKeyword('hi')).toBeNull()
    expect(guideKeyword('trade')).toBeNull()
  })
})

describe('console lines', () => {
  test('timestamps with or without seconds, levels and traded marks optional', () => {
    const lines = consoleLines(
      ['13:01:05 Zero Curse [630]: hi', '13:01 Zero Curse: hi', 'Zero Curse (Traded) [630]: hi', '13:03:57 Stampede! The Ape God has stirred up the elephants again!'].join('\n'),
      NOW,
    )
    expect(lines.map((l) => [l.speaker, l.level, l.timed])).toEqual([
      ['Zero Curse', 630, true],
      ['Zero Curse', null, true],
      ['Zero Curse', 630, false],
      [null, null, true],
    ])
    expect(lines[0]!.at).toEqual(at(13, 1, 5))
    expect(lines[1]!.at).toEqual(at(13, 1))
    expect(lines[2]!.at).toEqual(NOW)
  })

  test('a time later than now is from the day before', () => {
    expect(consoleLines('23:50 Guide Luke: Hello.', NOW)[0]!.at).toEqual(at(23, 50, 0, 9))
  })

  test('a saved window dates its lines from its header', () => {
    const file = `Channel NPCs saved at Wed Dec 09 23:59:00 2026\n\n23:58:00 Guide Luke: Hello.\n\nChannel NPCs saved at Thu Dec 10 13:18:33 2026\n\n13:01:13 Guide Luke: Hello.\n`
    expect(consoleLines(file, at(15, 0)).map((l) => l.at)).toEqual([at(23, 58, 0, 9), at(13, 1, 13)])
  })
})

describe('parseConsole', () => {
  test("a guide talk: each change's answer, counts and the asker", () => {
    const p = parseConsole(NPC_PASTE, { now: NOW, since: SINCE })
    expect(p.askers).toEqual(['Zero Curse'])
    expect(p.unknown).toEqual([])
    expect(p.guide.map((g) => g.change)).toEqual([
      'Deeplings',
      'Hive Born',
      'Horse Station',
      'Overhunting',
      'Swamp Fever',
      'The Fire-Feathered Serpent',
      "The Mummy's Curse",
      'Thornfire',
      'Twisted Waters',
    ])
    const hive = p.guide.find((g) => g.change === 'Hive Born')!
    expect(hive.count).toBe(20)
    expect(hive.says).toEqual([
      'The hives defences have fallen. Its armies are confused and in shambles. All structures are open for invaders.',
      '20 actions have been taken against the Hive Born. This position will hold for a while.',
    ])
    expect(hive.at).toBe(at(13, 1, 13).toISOString())
    expect(p.guide.find((g) => g.change === 'Deeplings')!.count).toBe(0)
  })

  test('the board: its newest reading, raids left out', () => {
    const p = parseConsole(BOARD_PASTE, { now: NOW, since: SINCE })
    expect(p.board?.at).toBe(at(13, 3, 57).toISOString())
    expect(p.board?.says.map((s) => matchBoard(s)!.change)).toEqual([
      'Poacher Caves',
      'Hive Outpost',
      'Nightmare Isles',
      'Nomads',
      'Noodles is Gone',
      'Oriental Trader',
      'Warpath',
      'Spirit Grounds',
    ])
    expect(p.guide).toEqual([])
  })

  test('an earlier board reading gives way to the later one', () => {
    const p = parseConsole(`12:00:00 Hail to the King! It's Kingsday in Thais, join the celebration!\n13:00:00 Stampede! The Ape God has stirred up Tiquanda's elephants again!`, {
      now: NOW,
      since: SINCE,
    })
    expect(p.board?.says).toEqual(["Stampede! The Ape God has stirred up Tiquanda's elephants again!"])
  })

  test('lines from before server save are left out', () => {
    const p = parseConsole(`09:59:00 Guide Luke: The great lake near Port Hope is clean.\n10:01:00 Guide Luke: The hive is well defended and prepared for war.`, { now: NOW, since: SINCE })
    expect(p.old).toBe(1)
    expect(p.guide.map((g) => g.change)).toEqual(['Hive Born'])
  })

  test("an answer we don't know, to a keyword we do", () => {
    const p = parseConsole(`13:00:00 Zero Curse [630]: mage tower\n13:00:01 Guide Luke: The raging mage is in his tower. ...\n13:00:01 Guide Luke: Beware.\n13:00:05 Zero Curse [630]: trade`, { now: NOW, since: SINCE })
    expect(p.unknown).toEqual([{ change: "The Mage's Tower", keyword: 'mage tower', says: ['The raging mage is in his tower.', 'Beware.'] }])
  })

  test('a partial selection still reads its cut lines', () => {
    const p = parseConsole(`ses near Thais and Venore are working normally.\n13:01:23 Zero Curse [630]: horestis\n13:01:24 Guide Luke: Horestis's body has been desecrated. By now, his cur`, { now: NOW, since: SINCE })
    expect(p.guide.map((g) => g.change)).toEqual(["The Mummy's Curse"])
  })

  test("the game's own Save Window file (two saves, other NPCs' talk)", () => {
    const file = `Channel NPCs saved Thu Dec 10 13:18:10 2026\r\n${NPC_PASTE.split('\n').join('\r\n')}\r\n13:06:06 Talking to Desmond Cheers and Benjamin\r\n13:06:09 Zero Curse [630]: rewards\r\n13:06:11 Desmond Cheers: Of course.\r\n13:08:17 Zero Curse [630]: hi - alori mort\r\n13:08:18 Armenius: Go away, little fly.\r\n\r\nChannel NPCs saved Thu Dec 10 13:18:33 2026\r\n13:18:24 Zero Curse [630]: hi\r\n13:18:25 Imbul: Hi, Zero Curse.\r\n`
    // Read the next day: the headers, not the reading time, date the lines.
    const p = parseConsole(file, { now: at(9, 0, 0, 11), since: SINCE })
    expect(p.guide).toHaveLength(9)
    expect(p.guide.find((g) => g.change === 'Hive Born')!.at).toBe(at(13, 1, 13).toISOString())
    expect(p.unknown).toEqual([])
    expect(p.untimed).toBe(false)
  })

  test('lines we do not use may have no time', () => {
    expect(parseConsole(`Channel NPCs saved somewhere\n13:01:00 Guide Luke: The great lake near Port Hope is clean.`, { now: NOW, since: SINCE }).untimed).toBe(false)
  })

  test('no timestamps: read as now', () => {
    const p = parseConsole(`Guide Luke: The great lake near Port Hope is clean.`, { now: NOW, since: SINCE })
    expect(p.untimed).toBe(true)
    expect(p.guide[0]!.at).toBe(NOW.toISOString())
  })
})

describe('a world\'s day', () => {
  test('merge keeps the newer reading of each', () => {
    const base: WorldStatus = {
      world: 'Antica',
      guide: { 'Hive Born': { change: 'Hive Born', at: at(12, 0).toISOString(), says: ['a'] }, Awash: { change: 'Awash', at: at(14, 0).toISOString(), says: ['b'] } },
      board: { at: at(14, 0).toISOString(), says: ['x'] },
    }
    const merged = mergeStatus(base, {
      guide: {
        'Hive Born': { change: 'Hive Born', at: at(13, 0).toISOString(), says: ['c'] },
        Awash: { change: 'Awash', at: at(13, 0).toISOString(), says: ['d'] },
      },
      board: { at: at(13, 0).toISOString(), says: ['y'] },
    })
    expect(merged.guide['Hive Born']!.says).toEqual(['c'])
    expect(merged.guide.Awash!.says).toEqual(['b'])
    expect(merged.board!.says).toEqual(['x'])
  })
})

describe('share links', () => {
  const read = parseConsole(`${NPC_PASTE}\n${BOARD_PASTE}`, { now: NOW, since: SINCE })
  const day: WorldStatus = { world: 'Antica', guide: Object.fromEntries(read.guide.map((g) => [g.change, g])), board: read.board }

  test('carry every answer, count, time and board line', () => {
    const link = encodeShare(day)!
    expect(link.length).toBeLessThan(90)
    const back = decodeShare(link)!
    expect(back.world).toBe('Antica')
    expect(Object.keys(back.guide).sort()).toEqual(Object.keys(day.guide).sort())
    for (const g of Object.values(day.guide)) {
      expect(back.guide[g.change]!.says[0]).toBe(g.says[0]!)
      expect(back.guide[g.change]!.count).toBe(g.count)
      expect(back.guide[g.change]!.at).toBe(g.at)
    }
    expect(back.board).toEqual(day.board)
  })

  test('a cut line still shares its whole sentence', () => {
    const cut: WorldStatus = { world: 'Antica', guide: { Awash: { change: 'Awash', at: NOW.toISOString(), says: ['tunnels under Kazordoon is drained and enough deeplings have'] } }, board: null }
    expect(decodeShare(encodeShare(cut)!)!.guide.Awash!.says[0]).toStartWith('The water in the mine tunnels under Kazordoon is drained and enough')
  })

  test('nothing to share is no link', () => {
    expect(encodeShare({ world: 'Antica', guide: {}, board: null })).toBeNull()
  })

  test('a link made now reads the same later (the lists only grow at their ends)', () => {
    // Hive Born stage 3 with 20 actions at 12:01:13Z, Nomads and Warpath on the board 2:44 later.
    const pinned: WorldStatus = {
      world: 'Antica',
      guide: { 'Hive Born': { change: 'Hive Born', at: '2026-12-10T12:01:13.000Z', says: [GUIDE_ANSWERS[3]!.says[2]!], count: 20 } },
      board: { at: '2026-12-10T12:03:57.000Z', says: [BOARD_LINES[13]!.says, BOARD_LINES[23]!.says] },
    }
    const link = 'Antica.AWsalIkBAwIVAAGkAQCAIAA'
    expect(encodeShare(pinned)).toBe(link)
    const back = decodeShare(link)!
    expect(back).toEqual(pinned)
    expect(back.board!.says.map((s) => matchBoard(s)!.change)).toEqual(['Nomads', 'Warpath'])
    expect(BOARD_LINES.length).toBeLessThanOrEqual(32)
  })

  test("a player's Dream Scar turn rides along, alone or with the readings", () => {
    const back = decodeShare(encodeShare(day, { dreamScar: 3 })!)!
    expect(back.dreamScar).toBe(3)
    expect(back.board).toEqual(day.board)
    const alone = decodeShare(encodeShare({ world: 'Antica', guide: {}, board: null }, { dreamScar: 0 })!)!
    expect(alone).toMatchObject({ world: 'Antica', guide: {}, board: null, dreamScar: 0 })
    // Not a turn: left out.
    expect(decodeShare(encodeShare(day, { dreamScar: 7 })!)!.dreamScar).toBeUndefined()
    // Older links have none.
    expect(decodeShare('Antica.AWsalIkBAwIVAAGkAQCAIAA')!.dreamScar).toBeUndefined()
  })

  test('garbage is no day', () => {
    for (const v of ['', 'Antica', 'Antica.', 'Antica.!!!', 'Antica.AA', 'lower.AWsalIkBAwIVAAGkAQCAIAA']) expect(decodeShare(v)).toBeNull()
  })
})
