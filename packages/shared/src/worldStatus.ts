/**
 * What players can read about their world in the game and nowhere else, and how to read it out of
 * the game's console.
 *
 * - Guide NPCs (Guide Luke in Thais and one in most towns) answer a keyword per world change with
 *   one fixed sentence per stage (`GUIDE_ANSWERS`, from TibiaWiki's world change pages, checked
 *   2026-12-10, and from players' own chat).
 * - The World Board (Adventurer's Guild, floor +1, near Charos) prints one fixed sentence per
 *   active mini world change to the Server Log (`BOARD_LINES`, TibiaWiki's "The World Board").
 *
 * `parseConsole` reads a copy of the console, or a file the game's "Save Window" wrote; a day's
 * reading is shared as a link (`encodeShare`). The client writes each line as
 * `[hh:mm[:ss] ]name[ (Traded)][ [level]]: text` (timestamps, seconds and levels are console
 * options), a server message without the name, and `{keyword}` links as plain text.
 */

/** A world change a Guide NPC knows, by its name in `worldChanges.data.ts`. */
export type GuideChange = {
  change: string
  /** What players say to ask (the first is the one guides list). */
  keywords: string[]
  /** Every answer we know, one per stage; a world change's answer is the first line of it. */
  says: string[]
  /** A second line with a count ("20 actions have been taken against the Hive Born."). */
  progress?: RegExp
}

export const GUIDE_ANSWERS: GuideChange[] = [
  {
    change: 'Awash',
    keywords: ['Awash'],
    says: [
      'The mine tunnels under Kazordoon are currently flooded. Coal is needed to get the waterpumps running.',
      'The mine tunnels under Kazordoon are currently flooded, but enough coal has been delivered to keep the waterpumps running. The tunnels should be dry soon.',
      'The water in the mine tunnels under Kazordoon is drained and enough deeplings have been killed today to ensure it remains that way.',
      'The water in the mine tunnels under Kazordoon is drained, but deeplings are trying to flood the mines again. If not enough are killed today, the tunnel will be flooded again.',
      'Too many deeplings survived during the last five days, they will flood the tunnels and nothing can stop them.',
    ],
  },
  {
    change: 'Deeplings',
    keywords: ['Deepling', 'Deeplings'],
    says: [
      'The creatures of the deep are currently hiding in the black waters beneath. If their god-king can be pleased with the treasures of the deep, a pathway may open to further venture into their area.',
      'God-king Qjell seems to be pleased, the floodgates to the Drowned Library have opened. However, a passage to reach the outer rim of the caves still has to be created.',
      "The inner arcanum of the deep has been breached. Now nothing can stop the assault on Qjell's dark guardians.",
    ],
    progress: /^(\d+) actions against the deeplings have been taken\./,
  },
  {
    change: 'Demon Wars',
    keywords: ['Demon War', 'Demon Wars'],
    says: [
      'The demon war is in a stalemate once again.',
      'The Shaburak demons are in advantage right now.',
      'The Shaburak have summoned their leaders and dominate the complex.',
      'The Askarak demons are in advantage right now.',
      'The Askarak have summoned their leaders and dominate the complex.',
    ],
  },
  {
    change: 'Hive Born',
    keywords: ['Hive'],
    says: [
      'The hive is well defended and prepared for war.',
      'The defences of the hive are breached. The hive structure to the east is open.',
      'The hives defences have fallen. Its armies are confused and in shambles. All structures are open for invaders.',
    ],
    progress: /^(\d+) actions have been taken against the hive born\./,
  },
  {
    change: 'Horse Station',
    keywords: ['Horses', 'Horse'],
    says: ['The horse services near Thais and Venore are working normally.'],
  },
  {
    change: 'Overhunting',
    keywords: ['Overhunting'],
    says: [
      "There are white deer roaming the region near Ab'Dendriel. Don't slay too many of them, or they will leave the region.",
      "The number of white deer near Ab'Dendriel seems to be dwindling. If that continues, we will have to watch out for some starving wolves.",
      "Starving wolves are roaming the region near Ab'Dendriel. As long as they are there, no white deer will return.",
      "Too many white deer have already been slain near Ab'Dendriel. Their population will leave the region soon.",
    ],
  },
  {
    change: 'Steamship',
    keywords: ['Steamship'],
    says: [
      'The steamship from Thais to Kazordoon is currently not running - coal is needed to activate the service once again.',
      'The steamship from Thais to Kazordoon is currently not running, but enough coal has been delivered to start the working week tomorrow.',
    ],
  },
  {
    change: 'Swamp Fever',
    keywords: ['Swamp Fever'],
    says: ['The swamp fever in Venore is currently under control, but medicine is direly needed to prevent the next outbreak.'],
  },
  {
    change: 'The Fire-Feathered Serpent',
    keywords: ['Sea Serpent'],
    says: [
      'The Fire-Feathered Serpent is fast asleep.',
      'The Fire-Feathered Serpent dreams and the earth is bleeding lava.',
      'The Fire-Feathered Serpent is awake. Renegade Quara control the sunken regions of Oramond.',
    ],
  },
  { change: "The Mage's Tower", keywords: ['Mage Tower'], says: [] },
  {
    change: "The Mummy's Curse",
    keywords: ['Horestis'],
    says: [
      "Horestis near Ankrahmun is slumbering in his tomb. I wouldn't disrupt his sleep if I were you - this might be better for us all. Seriously.",
      'The great Pharaoh Horestis near Ankrahmun has risen from his slumber to crush all intruders.',
      "Horestis's body has been desecrated. His curse now hangs over Ankrahmun like the shadow of the vulture and his tomb is almost empty.",
      "Horestis's body has been desecrated. By now, his curse has ended though. His minions are recovering slowly.",
    ],
  },
  { change: "Their Master's Voice", keywords: ["Master's Voice", 'Masters Voice'], says: [] },
  {
    change: 'Thornfire',
    keywords: ['Thornfire'],
    says: ['Countless firestarters are in their cells below Shadowthorn, but right now they are safely guarded.'],
  },
  {
    change: 'Twisted Waters',
    keywords: ['Twisted Waters'],
    says: [
      'The great lake near Port Hope is clean.',
      'Corpses are piling up in the great lake near Port Hope and the water is about to become dirty',
      'The great lake near Port Hope is dirty. Shimmer swimmers can be seen under the surface.',
      'The great lake near Port Hope is dirty. No shimmer swimmers have been seen under the surface for quite some time now.',
    ],
  },
]

/** One World Board sentence: the mini world change it means, by its name in `miniWorldChanges.data.ts`. */
export type BoardLine = { change: string; says: string; variant?: string }

export const BOARD_LINES: BoardLine[] = [
  { change: 'Fury Gates', says: 'A fiery fury gate has opened near one of the major cities somewhere in Tibia.' },
  { change: 'Chakoya Iceberg', says: 'A big iceberg has been washed up at the coast north of Port Hope. It seems to be inhabited by strange white furballs.' },
  { change: 'Poacher Caves', variant: 'game dominates', says: 'The wild animals north of the Green Claw Swamp clearly dominate the area. But poachers come here to hunt them.' },
  { change: 'Poacher Caves', variant: 'poachers dominate', says: 'Poachers are ravaging the wildlife north of the Green Claw Swamp. But the animals seem to fight back!' },
  { change: 'Poacher Caves', variant: 'ghost wolves dominate', says: 'Poachers have slaughtered nearly all wild animals north of the Green Claw Swamp. But vengeful spirits show up there now!' },
  { change: 'Hive Outpost', says: 'A hive infestation has been sighted south-west of Liberty Bay! An unnerving humming and buzzing is filling the air.' },
  { change: 'Jungle Camp', says: 'Strange sounds echo through Trapwood as hunters and dworcs fight over the holy grounds and the game that roams there.' },
  { change: 'Nightmare Isles', variant: "portal on Darama's northernmost coast", says: 'A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the northernmost coast!' },
  { change: 'Nightmare Isles', variant: 'portal by the river near Drefia', says: 'A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the river near Drefia!' },
  { change: 'Nightmare Isles', variant: 'portal by the Ankrahmun tar pits', says: 'A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the Ankrahmun tar pits!' },
  { change: 'Grimvale', says: 'The full moon has a strange impact on the island of Grimvale. The small forest there seems darker, filled with nightly howls.' },
  { change: 'Stampede', says: "Stampede! The Ape God has stirred up Tiquanda's elephants again!" },
  { change: 'Bank Robbery', says: 'Several banks in major coastal towns are being robbed! The thieves are still on the loose!' },
  { change: 'Nomads', says: "Nomads travel the eternal sands of Ankrahmun's desert. There must be a camp somewhere." },
  { change: 'Thawing', says: 'Judging by the unnerved mammoths in Svargrond, enough snow has melted away to reveal some very special flora.' },
  { change: 'River Runs Deep', says: 'The river in Zao Steppe runs deep, there may be more fish than usual!' },
  { change: 'Noodles is Gone', says: 'Not again! Noodles has taken some royal freedom and left the castle, after him in the name of the king!' },
  { change: 'Oriental Trader', says: 'Oriental ships sighted! A trader for exotic creature products may currently be visiting Carlin, Ankrahmun or Liberty Bay.' },
  { change: 'Lumberjack', says: "Looks like the Queen's own royal trees are being cut down! The lumberjacks responsible shall be put to justice." },
  { change: 'Fire from the Earth', says: 'The volcano on Goroma sends its fiery message into the sky. A lot of creatures are flooding the lands together with its lava.' },
  { change: 'Kingsday', says: "Hail to the King! It's Kingsday in Thais, join the celebration!" },
  { change: 'Down the Drain', says: 'The river south of the outlaw camp is flooding. A small island there should now be reachable safely.' },
  { change: 'Bored', says: 'Sharpen your sword! The witch Wyda seems to be bored so pay her a visit!' },
  { change: 'Warpath', says: 'Bibby Bloodbath and her crew are roaming the lands, destroying everything in their path.' },
  { change: 'Spider Nest', says: 'A whole nest of spiders needs to be exterminated as Mamma Longlegs is on the loose.' },
  { change: "Devovorga's Essence", says: "In case you have some spare tentacle pieces, you can now use Devovorga's very essence to enter a boss lair!" },
  { change: 'Chyllfroest', says: 'An ice bridge now connects Svargrond to a frosty island, where monsters and a strange frozen creature have been sighted.' },
  { change: 'Spirit Grounds', variant: 'gate in the Daramian mountains', says: 'Adventurers have told of a Spirit Gate in the Daramian mountains. Fight the restless undead!' },
  { change: 'Spirit Grounds', variant: 'gate in the Ghostlands', says: 'Adventurers have told of a Spirit Gate in the Ghostlands. Fight the restless undead!' },
  { change: 'Spirit Grounds', variant: 'gate in Vengoth', says: 'Adventurers have told of a Spirit Gate in Vengoth. Fight the restless undead!' },
]

/** Lowercase, plain apostrophes and dashes, `{keyword}` braces gone, one space, no trailing "...". */
export function normText(s: string): string {
  return s
    .replace(/[‘’´`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*(\.\.\.|…)$/, '')
    .toLowerCase()
}

/** A partial selection cuts the first and last line; a piece this long still says which sentence. */
const MIN_PIECE = 30

/** The one known sentence `text` is, or is a long enough piece of. */
function matchSentence<T>(text: string, list: { says: string; item: T }[]): T | null {
  const n = normText(text)
  if (!n) return null
  const whole = list.find((s) => n.includes(normText(s.says)))
  if (whole) return whole.item
  if (n.length < MIN_PIECE) return null
  const pieces = list.filter((s) => normText(s.says).includes(n))
  return pieces.length === 1 ? pieces[0]!.item : null
}

const GUIDE_SENTENCES = GUIDE_ANSWERS.flatMap((g) => g.says.map((says) => ({ says, item: g })))
const BOARD_SENTENCES = BOARD_LINES.map((b) => ({ says: b.says, item: b }))

/** The world change a guide's line answers, and its count when it is the count line. */
export function matchGuide(text: string): { change: GuideChange; count?: number } | null {
  const n = normText(text)
  for (const g of GUIDE_ANSWERS) {
    const m = g.progress?.exec(n)
    if (m) return { change: g, count: Number(m[1]) }
  }
  const g = matchSentence(text, GUIDE_SENTENCES)
  return g ? { change: g } : null
}

export function matchBoard(text: string): BoardLine | null {
  return matchSentence(text, BOARD_SENTENCES)
}

/** The world change a player's line asks a guide about ("horse" asks about "Horses"). */
export function guideKeyword(text: string): GuideChange | null {
  const n = normText(text).replace(/[?!.]+$/, '')
  if (n.length < 3) return null
  return GUIDE_ANSWERS.find((g) => g.keywords.some((k) => normText(k) === n)) ?? GUIDE_ANSWERS.find((g) => g.keywords.some((k) => n.length >= 4 && normText(k).startsWith(n))) ?? null
}

// ---- reading the console

export type ConsoleLine = {
  /** When it was said, from its timestamp (the time it was read when the console hides them). */
  at: Date
  /** Whether `at` came from the line itself. */
  timed: boolean
  /** The speaker; null for server messages (the World Board's). */
  speaker: string | null
  level: number | null
  text: string
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Save Window" heads what it appends with the moment it saved: "… Wed Dec 10 13:18:33 2026". */
const SAVED_AT = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})\b/
const TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(.*)$/
/** A speaker: no colon or bracket in the name, then an optional " (Traded)" and " [level]". */
const SPEAKER = /^([^:[\]()]{2,40}?)(?: \(Traded\))?(?: \[(\d{1,5})\])?: (.*)$/

/**
 * The console's lines, each with when it was said. A line's time is the client's clock (the
 * player's own time zone) and has no date: it is the last such time at or before the moment the
 * text was saved (a "Save Window" header) or read (`now`).
 */
export function consoleLines(text: string, now: Date): ConsoleLine[] {
  const out: ConsoleLine[] = []
  let ref = now
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const saved = SAVED_AT.exec(line)
    if (saved && !TIME.test(line)) {
      const [, mon, d, h, mi, s, y] = saved
      ref = new Date(Number(y), MONTHS.indexOf(mon!), Number(d), Number(h), Number(mi), Number(s))
      continue
    }
    const timed = TIME.exec(line)
    let at = ref
    let rest = line
    if (timed) {
      const [, h, mi, s, body] = timed
      const day = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), Number(h), Number(mi), Number(s ?? 0))
      // A minute of slack for the clock and for times shown without seconds.
      if (day.getTime() > ref.getTime() + 60_000) day.setDate(day.getDate() - 1)
      at = day
      rest = body!
    }
    const sp = SPEAKER.exec(rest)
    out.push(
      sp
        ? { at, timed: !!timed, speaker: sp[1]!.trim(), level: sp[2] ? Number(sp[2]) : null, text: sp[3]!.trim() }
        : { at, timed: !!timed, speaker: null, level: null, text: rest },
    )
  }
  return out
}

/** A guide's answer about one world change: its lines as said, the newest of the paste. */
export type GuideReport = { change: string; at: string; says: string[]; count?: number }
/** One reading of the World Board: every mini world change it listed. */
export type BoardReport = { at: string; says: string[] }
/** A guide's answer we don't know yet, to a keyword we do. */
export type UnknownAnswer = { change: string; keyword: string; says: string[] }

export type ParsedConsole = {
  guide: GuideReport[]
  board: BoardReport | null
  unknown: UnknownAnswer[]
  /** Players who asked the guides (by name), to tell whose chat it is. */
  askers: string[]
  /** Lines left out for being from before `since`. */
  old: number
  /** Whether a line we used had no timestamp (taken as read at `now`). */
  untimed: boolean
}

const isGuide = (speaker: string | null) => !!speaker && /^Guide [A-Z]/.test(speaker)
/** Lines the board prints at once share a second; a reading is the lines within this of each other. */
const BOARD_GAP_MS = 5_000
/** A count line comes right after its answer. */
const PROGRESS_GAP_MS = 10_000

const answerText = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/\s*(\.\.\.|…)$/, '')

/**
 * What a console paste (or a saved window) says about the world, from `since` (the last server
 * save) on: each world change's newest guide answer, the newest World Board reading, and the
 * answers to known keywords we don't recognise.
 */
export function parseConsole(text: string, { now, since }: { now: Date; since: Date }): ParsedConsole {
  const all = consoleLines(text, now)
  const lines = all.filter((l) => l.at.getTime() >= since.getTime())
  const guide = new Map<string, GuideReport>()
  const unknown: UnknownAnswer[] = []
  const askers = new Set<string>()
  let untimed = false
  let asked: { change: GuideChange; keyword: string; says: string[]; known: boolean } | null = null
  const closeAsk = () => {
    if (asked && !asked.known && asked.says.length) unknown.push({ change: asked.change.change, keyword: asked.keyword, says: asked.says })
    asked = null
  }

  for (const l of lines) {
    if (l.speaker && !isGuide(l.speaker)) {
      // A player's line: a keyword opens the answer that follows.
      closeAsk()
      const g = guideKeyword(l.text)
      if (g) {
        askers.add(l.speaker)
        asked = { change: g, keyword: l.text.trim(), says: [], known: false }
      } else if (/^(hi|hello|hey)$/i.test(l.text.trim())) askers.add(l.speaker)
      continue
    }
    if (!isGuide(l.speaker)) continue
    const m = matchGuide(l.text)
    if (asked && (!m || m.change === asked.change)) {
      asked.says.push(answerText(l.text))
      if (m) asked.known = true
    }
    if (!m) continue
    if (!l.timed) untimed = true
    const at = l.at.toISOString()
    const prev = guide.get(m.change.change)
    if (m.count != null) {
      // The count belongs to the answer just before it.
      if (prev && l.at.getTime() - Date.parse(prev.at) <= PROGRESS_GAP_MS) {
        prev.count = m.count
        prev.says.push(answerText(l.text))
      }
      continue
    }
    if (!prev || Date.parse(prev.at) <= l.at.getTime()) guide.set(m.change.change, { change: m.change.change, at, says: [answerText(l.text)] })
  }
  closeAsk()

  // The board's newest reading: its lines within a few seconds of each other.
  const boardLines = lines.filter((l) => !l.speaker && matchBoard(l.text))
  let board: BoardReport | null = null
  if (boardLines.some((l) => !l.timed)) untimed = true
  if (boardLines.length) {
    const last = boardLines.reduce((a, b) => (b.at.getTime() >= a.at.getTime() ? b : a))
    const reading = boardLines.filter((l) => Math.abs(last.at.getTime() - l.at.getTime()) <= BOARD_GAP_MS)
    const says = [...new Set(reading.map((l) => answerText(l.text)))]
    board = { at: last.at.toISOString(), says }
  }

  return {
    guide: [...guide.values()].sort((a, b) => a.change.localeCompare(b.change)),
    board,
    unknown,
    askers: [...askers],
    old: all.length - lines.length,
    untimed,
  }
}

// ---- a world's day, and sharing it

/** A world's day (server save to server save) as far as someone read it from the game. */
export type WorldStatus = {
  world: string
  guide: Record<string, GuideReport>
  board: BoardReport | null
}

/** `status` with `more` merged in: per world change and for the board, the newer reading wins. */
export function mergeStatus(status: WorldStatus, more: Pick<WorldStatus, 'guide' | 'board'>): WorldStatus {
  const guide = { ...status.guide }
  for (const g of Object.values(more.guide)) if (!guide[g.change] || Date.parse(guide[g.change]!.at) <= Date.parse(g.at)) guide[g.change] = g
  const board = more.board && (!status.board || Date.parse(status.board.at) <= Date.parse(more.board.at)) ? more.board : status.board
  return { ...status, guide, board }
}

/** Which of `g.says` a guide's line is (the parser already knew it is one of them). */
function sentenceIndex(g: GuideChange, text: string): number {
  const n = normText(text)
  const whole = g.says.findIndex((s) => n.includes(normText(s)))
  return whole >= 0 ? whole : g.says.findIndex((s) => normText(s).includes(n))
}

/*
 * A share link carries a day as indexes into GUIDE_ANSWERS (and each one's `says`) and BOARD_LINES,
 * so it is short and can only say what the game says. Those lists may only grow at their ends: a
 * link made today must read the same later (the tests pin a link).
 *
 * Bytes (then base64url): version, the earliest reading in seconds (u32), the guide answers
 * (count, then per answer: change, sentence, count + 1 or 0, seconds after the earliest), and the
 * board (0, or 1 then seconds after the earliest and a u32 mask of BOARD_LINES). Then optional
 * tagged fields, each a tag byte and its value, which older links simply don't have:
 * - 1: the world's Dream Scar turn as a player set it (an offset, 0-4; see the site's dreamScar).
 * A reader stops at a tag it doesn't know.
 *
 * Only what players read in the game goes in a link: never anything Observer reported.
 */
const SHARE_VERSION = 1

function varint(out: number[], n: number) {
  let v = Math.max(0, Math.floor(n))
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80)
    v = Math.floor(v / 0x80)
  }
  out.push(v)
}
const u32 = (out: number[], n: number) => out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)

function toBase64Url(bytes: number[]): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromBase64Url(s: string): number[] {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return [...bin].map((c) => c.charCodeAt(0))
}

/** What a share link carries besides the day's readings. */
export type ShareExtras = { dreamScar?: number }
/** A share link's contents: the day's readings and the extras. */
export type SharedDay = WorldStatus & ShareExtras

const TAG_DREAM_SCAR = 1
const validDreamScar = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 5

/** The `ws` value of a share link for `status` (and `extras`); null when there is nothing in it to share. */
export function encodeShare(status: WorldStatus, extras: ShareExtras = {}): string | null {
  const guide = Object.values(status.guide).flatMap((r) => {
    const ci = GUIDE_ANSWERS.findIndex((g) => g.change === r.change)
    const si = ci >= 0 && r.says[0] ? sentenceIndex(GUIDE_ANSWERS[ci]!, r.says[0]) : -1
    return si >= 0 ? [{ ci, si, count: r.count, at: Math.floor(Date.parse(r.at) / 1000) }] : []
  })
  let mask = 0
  for (const s of status.board?.says ?? []) {
    const b = matchBoard(s)
    if (b) mask |= 1 << BOARD_LINES.indexOf(b)
  }
  const boardAt = status.board && mask ? Math.floor(Date.parse(status.board.at) / 1000) : null
  const times = [...guide.map((g) => g.at), ...(boardAt != null ? [boardAt] : [])]
  const dreamScar = validDreamScar(extras.dreamScar) ? extras.dreamScar : null
  if (!times.length && dreamScar == null) return null
  const base = times.length ? Math.min(...times) : Math.floor(Date.now() / 1000)
  const out: number[] = [SHARE_VERSION]
  u32(out, base)
  out.push(guide.length)
  for (const g of guide) {
    out.push(g.ci, g.si)
    varint(out, g.count != null ? g.count + 1 : 0)
    varint(out, g.at - base)
  }
  if (boardAt == null) out.push(0)
  else {
    out.push(1)
    varint(out, boardAt - base)
    u32(out, mask >>> 0)
  }
  if (dreamScar != null) out.push(TAG_DREAM_SCAR, dreamScar)
  return `${status.world}.${toBase64Url(out)}`
}

/** The day a share link's `ws` value carries; null when it isn't one we can read. */
export function decodeShare(value: string): SharedDay | null {
  const dot = value.lastIndexOf('.')
  const world = value.slice(0, dot).trim()
  if (dot <= 0 || !/^[A-Z][A-Za-z' -]{1,30}$/.test(world)) return null
  let bytes: number[]
  try {
    bytes = fromBase64Url(value.slice(dot + 1))
  } catch {
    return null
  }
  let i = 0
  const byte = () => {
    if (i >= bytes.length) throw new Error('short')
    return bytes[i++]!
  }
  const readVarint = () => {
    let n = 0
    let mul = 1
    for (;;) {
      const b = byte()
      n += (b & 0x7f) * mul
      if (!(b & 0x80)) return n
      mul *= 0x80
      if (mul > 2 ** 35) throw new Error('varint')
    }
  }
  const readU32 = () => ((byte() << 24) | (byte() << 16) | (byte() << 8) | byte()) >>> 0
  const iso = (sec: number) => new Date(sec * 1000).toISOString()
  try {
    if (byte() !== SHARE_VERSION) return null
    const base = readU32()
    const guide: Record<string, GuideReport> = {}
    const n = byte()
    for (let k = 0; k < n; k++) {
      const g = GUIDE_ANSWERS[byte()]
      const says = g?.says[byte()]
      const count = readVarint()
      const at = iso(base + readVarint())
      if (!g || !says) continue
      guide[g.change] = { change: g.change, at, says: [says], ...(count ? { count: count - 1 } : {}) }
    }
    let board: BoardReport | null = null
    if (byte() === 1) {
      const at = iso(base + readVarint())
      const mask = readU32()
      const says = BOARD_LINES.filter((_, b) => mask & (1 << b)).map((b) => b.says)
      if (says.length) board = { at, says }
    }
    const extras: ShareExtras = {}
    while (i < bytes.length) {
      const tag = byte()
      if (tag !== TAG_DREAM_SCAR) break
      const offset = byte()
      if (validDreamScar(offset)) extras.dreamScar = offset
    }
    return { world, guide, board, ...extras }
  } catch {
    return null
  }
}
