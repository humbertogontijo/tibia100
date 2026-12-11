/**
 * The character file: how characters are stored (localStorage), backed up and exported. It is a
 * JSON object `{ version, exported_at, ids, sections }` whose entries are `{ id, name, … }`, with
 * our own fields written straight onto it: character details at the top, and per entry our `key`
 * plus what the file doesn't otherwise track (`step`, `added`, …).
 *
 * `ids: 'game'` says the entries' `id` is the game's id (achievement id, race id, male look type,
 * mount look type, title id, quest log id; see the data pipeline's `gameIds.ts`). `null` where the
 * game id isn't known (quests have none: only their quest line does, written as `line`).
 *
 * Reading prefers `key`, then `id`, then the name, so files read without the catalog. The `id` is
 * only trusted in a file marked `ids: 'game'`: other trackers' files (Tibia Draptor's) number
 * their lists themselves, so theirs are read by name. Store outfits
 * and mounts share the `outfits` / `mounts` sections with the tracked ones (they go to
 * `storeOutfit` / `storeMount`). Quests live inside quest lines: `quest_lines` holds the tracked
 * lines (finished in `quest`, in progress in `questActive`), `quests` the quests inside them with
 * their stage (`subquest`). A quest that is the only one of a tracked line stands for the line:
 * reading it sets the line. Charms carry their stage (`charms`). What we can't place (not in the
 * catalog, quests not started) is kept in `Character.foreign` and written back as it came; so are
 * the fields of placed entries that we don't use (`Character.extra`). Sections we don't know are
 * kept whole and written back, so a newer file's data isn't lost.
 */
import { BESTIARY_KILLS, BOSS_KILLS, VERY_RARE_KILLS, asBossClass, asDifficulty } from '@tibia100/shared/completion'
import { STEP_MAX, normalizeLookup, type Catalog, type MonsterMetric, type ExtraList, type Metric } from './catalog'
import type { Character, ForeignEntry } from './characters'

export type FileEntry = ForeignEntry & {
  id: number | null
  name: string
  key?: string
  /** Bestiary / bosstiary: our step (see `STEP_MAX`). Kill counts and progress are written too. */
  step?: number
  kills?: number
  progress?: number
  /** Quests: 0 not started, 1 in progress, 2 completed. Animus: above 0 once unlocked. */
  stage?: number
  /** Outfits: completeness (0 base, 1 some addons, 2 complete). */
  status?: number
  note?: string | null
  /** When it was added (epoch ms). */
  added?: number
  /** A store outfit / mount (an extra, see `Character.storeOutfit`). */
  store?: boolean
  /** Quests: their quest line's game id (quest log id). */
  line?: number
}

export const SECTIONS = [
  'achievements',
  'bestiary',
  'echo_wardens',
  'bosstiary',
  'charms',
  'gem_mods',
  'animus_mastery',
  'mounts',
  'outfits',
  'quest_lines',
  'quests',
  'titles',
] as const
export type Section = (typeof SECTIONS)[number]

export type CharacterFile = {
  version: 1
  exported_at: string
  ids?: 'game'
  sections: Partial<Record<Section, FileEntry[]>>
} & Partial<Omit<Character, FileField>>

/** `Character` fields that live in the sections, not at the top of the file. */
type FileField =
  | 'achievement' | 'bestiary' | 'bosstiary' | 'quest' | 'questActive' | 'mount' | 'outfit' | 'title' | 'echo'
  | 'animus' | 'storeOutfit' | 'storeMount' | 'charms' | 'steps' | 'added' | 'kills' | 'notes' | 'foreign' | 'extra'
  | 'gemMods' | 'subquest'

/** Catalog list behind each section; `title` uses `catalog.title`, extras `catalog.extraIndex`. */
type CatList = Metric | 'title' | ExtraList
/** The `Character` field an entry goes to. */
type Field =
  | 'achievement' | 'bestiary' | 'echo' | 'bosstiary' | 'animus' | 'mount' | 'storeMount' | 'outfit' | 'storeOutfit'
  | 'quest' | 'questActive' | 'subquest' | 'title' | 'charms' | 'gemMods'

/** Each section's lists, tried in order when reading (the first is the tracked one). */
const MAPPED: { section: Section; lists: { field: Field; list: CatList }[] }[] = [
  { section: 'achievements', lists: [{ field: 'achievement', list: 'achievement' }] },
  { section: 'bestiary', lists: [{ field: 'bestiary', list: 'bestiary' }] },
  { section: 'echo_wardens', lists: [{ field: 'echo', list: 'bestiary' }] },
  { section: 'bosstiary', lists: [{ field: 'bosstiary', list: 'bosstiary' }] },
  { section: 'charms', lists: [{ field: 'charms', list: 'charm' }] },
  { section: 'gem_mods', lists: [{ field: 'gemMods', list: 'gemMod' }] },
  { section: 'animus_mastery', lists: [{ field: 'animus', list: 'bestiary' }] },
  { section: 'mounts', lists: [{ field: 'mount', list: 'mount' }, { field: 'storeMount', list: 'storeMount' }] },
  { section: 'outfits', lists: [{ field: 'outfit', list: 'outfit' }, { field: 'storeOutfit', list: 'storeOutfit' }] },
  { section: 'quest_lines', lists: [{ field: 'quest', list: 'quest' }] },
  { section: 'quests', lists: [{ field: 'subquest', list: 'subquest' }] },
  { section: 'titles', lists: [{ field: 'title', list: 'title' }] },
]

/** Quest `stage`: 0 not started, 1 in progress, 2 completed. */
const QUEST_ACTIVE = 1
const QUEST_DONE = 2
const ANIMUS_UNLOCKED = 2

/** Entry fields read into the character (or rewritten from it); the rest is kept in `extra`. */
const USED = new Set(['id', 'name', 'key', 'step', 'kills', 'progress', 'status', 'note', 'added', 'store', 'grade', 'line'])

/** What a placed entry carries that we don't use. Animus `stage` counts unless it's the one we write. */
function extraFields(field: Field, e: FileEntry): ForeignEntry | null {
  let out: ForeignEntry | null = null
  for (const [k, v] of Object.entries(e)) {
    if (USED.has(k) || v === undefined) continue
    if (k === 'stage' && (field === 'quest' || field === 'questActive' || field === 'subquest' || field === 'charms' || (field === 'animus' && v === ANIMUS_UNLOCKED))) continue
    ;(out ??= {})[k] = v
  }
  return out
}

// ---- catalog lookups ---------------------------------------------------------------------------

type Named = { key: string; name: string; gid?: number }
type Lookup = {
  entry: (list: CatList, key: string) => Named | undefined
  byId: (list: CatList, id: number) => string | undefined
  byName: (list: CatList, name: string) => string | undefined
}

const lookups = new WeakMap<Catalog, Lookup>()

function lookupFor(catalog: Catalog): Lookup {
  let l = lookups.get(catalog)
  if (l) return l
  const isExtra = (list: CatList): list is ExtraList =>
    list === 'storeOutfit' || list === 'storeMount' || list === 'charm' || list === 'gemMod' || list === 'questLine' || list === 'subquest'
  const lists = (list: CatList): Named[] => (list === 'title' ? catalog.title : (catalog[list] as Named[]))
  const idMaps = new Map<CatList, Map<number, string>>()
  /** Names for the lists `catalog.byName` doesn't cover. */
  const names = new Map<CatList, Map<string, string>>()
  const namesOf = (list: CatList) => {
    let m = names.get(list)
    if (!m) {
      m = new Map()
      for (const e of lists(list)) {
        m.set(normalizeLookup(e.name), e.key)
        const female = list === 'title' ? (e as { female?: string }).female : undefined
        if (female) m.set(normalizeLookup(female), e.key)
      }
      names.set(list, m)
    }
    return m
  }
  l = {
    entry: (list, key) =>
      list === 'title'
        ? catalog.titleIndex.get(key)
        : isExtra(list)
          ? (catalog.extraIndex[list].get(key) as Named | undefined)
          : (catalog.index[list].get(key) as Named | undefined),
    byId: (list, id) => {
      let m = idMaps.get(list)
      if (!m) {
        m = new Map()
        for (const e of lists(list)) if (e.gid != null && !m.has(e.gid)) m.set(e.gid, e.key)
        idMaps.set(list, m)
      }
      return m.get(id)
    },
    byName: (list, name) => {
      const n = normalizeLookup(name.replace(/\s*\(Mount\)$/i, '').replace(/ Outfit$/, ''))
      return (list === 'title' || isExtra(list) ? namesOf(list).get(n) : catalog.byName[list].get(n)) ?? OTHER_NAMES[list]?.[n]
    },
  }
  lookups.set(catalog, l)
  return l
}

/**
 * Names other trackers give monsters that differ from the wiki's, where the game gives several the
 * same name: Tibia Draptor's plain "Nomad" is Nomad (Basic), and it spells Horse (Grey) "Gray".
 * (Its other variants carry the wiki's words: "Nomad (Blue)", "Butterfly (Red)", …)
 */
const OTHER_NAMES: Partial<Record<CatList, Record<string, string>>> = {
  bestiary: { nomad: 'nomadbasic', horsegray: 'horsegrey' },
}

/** Names of keys seen in stored files, for writing files before the catalog has loaded. */
const seenNames = new Map<string, string>()

/** The quest a tracked quest line consists of, when it is exactly one. */
function singleQuestOf(catalog: Catalog, lineKey: string): string | undefined {
  const line = catalog.extraIndex.questLine.get(lineKey)
  return line?.tracked && line.quests.length === 1 ? line.quests[0] : undefined
}

// ---- kills ↔ steps ------------------------------------------------------------------------------

/** Bestiary step (0-4) from kills, as the bazaar records it: 1 once killed, +1 per threshold. */
export function bestiaryStepFromKills(kills: number, t: readonly [number, number, number]): number {
  if (kills >= t[2]) return 4
  if (kills >= t[1]) return 3
  if (kills >= t[0]) return 2
  return kills > 0 ? 1 : 0
}

/** Bosstiary step (0 killed, 1 Prowess, 2 Expertise, 3 Mastery) from kills. */
export function bossStepFromKills(kills: number, t: readonly [number, number, number]): number {
  return kills >= t[2] ? 3 : kills >= t[1] ? 2 : kills >= t[0] ? 1 : 0
}

/**
 * The fewest kills a step takes, the inverse of `bestiaryStepFromKills` / `bossStepFromKills`
 * (bestiary step 1 and a listed boss: one kill). Null when there's nothing to fill: the catalog
 * doesn't know the thresholds, or the step needs no kills.
 */
export function minKillsForStep(catalog: Catalog | null, metric: MonsterMetric, key: string, step: number): number | null {
  if (metric === 'bestiary' && step === 1) return 1
  if (metric === 'bestiary' && step === 0) return null
  const t = thresholds(catalog, metric, key)
  if (!t) return null
  if (metric === 'bestiary') return t[step - 2] ?? null
  return step === 0 ? 1 : (t[step - 1] ?? null)
}

/** Kills to reach a monster's first, second and final stage (bestiary) or Prowess, Expertise and
 * Mastery (bosstiary); null when the catalog doesn't know its difficulty or class. */
export function killThresholds(catalog: Catalog | null, metric: MonsterMetric, key: string): readonly [number, number, number] | null {
  return thresholds(catalog, metric, key)
}

function thresholds(catalog: Catalog | null, metric: MonsterMetric, key: string): readonly [number, number, number] | null {
  if (!catalog) return null
  if (metric === 'bestiary') {
    const e = catalog.index.bestiary.get(key)
    if (e?.rare) return VERY_RARE_KILLS
    const d = asDifficulty(e?.difficulty)
    return d ? BESTIARY_KILLS[d] : null
  }
  const c = asBossClass(catalog.index.bosstiary.get(key)?.class)
  return c ? BOSS_KILLS[c] : null
}

/** Fewest kills a monster's step implies, or null when its thresholds aren't known. */
export function minKillsAt(catalog: Catalog | null, metric: MonsterMetric, key: string, step: number): number | null {
  const t = thresholds(catalog, metric, key)
  return t ? killsAtStep(metric, t, step) : null
}

/** Fewest kills a step implies. */
function killsAtStep(metric: MonsterMetric, t: readonly [number, number, number], step: number): number {
  return metric === 'bestiary' ? ([0, 1, t[0], t[1], t[2]][step] ?? 0) : ([1, t[0], t[1], t[2]][step] ?? 1)
}

// ---- write ---------------------------------------------------------------------------------------

/** Outfit completeness: 0 base, 1 some addons, 2 complete. */
function outfitStatus(catalog: Catalog | null, key: string, addons: number): number {
  const rule = catalog?.index.outfit.get(key)?.addonRule
  const full = rule === 'none' || (rule === 'one' ? addons !== 0 : addons === 3)
  return full ? 2 : addons ? 1 : 0
}

/** The character as a file, with the game's ids (`id: null` where the game id isn't known). */
export function toCharacterFile(c: Character, catalog: Catalog | null): CharacterFile {
  const look = catalog ? lookupFor(catalog) : null
  const sections: CharacterFile['sections'] = {}
  /** What a section holds: each key with the field it comes from. */
  const itemsOf = (field: Field): string[] => {
    switch (field) {
      case 'outfit':
        return Object.keys(c.outfit)
      case 'storeOutfit':
        return Object.keys(c.storeOutfit ?? {})
      case 'charms':
        return Object.keys(c.charms ?? {})
      case 'gemMods':
        return Object.keys(c.gemMods ?? {})
      case 'subquest':
        return Object.keys(c.subquest ?? {})
      default:
        return c[field] ?? []
    }
  }
  for (const { section, lists } of MAPPED) {
    const out: FileEntry[] = []
    const names = new Set<string>()
    const all = lists.flatMap(({ field, list }) => [
      ...itemsOf(field).map((key) => ({ field, list, key })),
      // Quests in progress share the quests section.
      ...(field === 'quest' ? (c.questActive ?? []).map((key) => ({ field: 'questActive' as Field, list, key })) : []),
    ])
    for (const { field, list, key } of all) {
      const e = look?.entry(list, key)
      const id = e?.gid ?? null
      const name = e?.name ?? seenNames.get(`${list}:${key}`) ?? key
      names.add(normalizeLookup(name))
      const row: FileEntry = { id, name, key }
      if (field === 'storeOutfit' || field === 'storeMount') row.store = true
      const metric = field === 'achievement' || field === 'bestiary' || field === 'bosstiary' || field === 'quest' || field === 'mount' || field === 'outfit' ? field : null
      const added = metric ? c.added?.[metric]?.[key] : undefined
      if (field === 'bestiary' || field === 'bosstiary') {
        const step = c.steps?.[field]?.[key]
        const t = thresholds(catalog, field, key)
        const kills = c.kills?.[field]?.[key] ?? (t && step != null ? killsAtStep(field, t, step) : undefined)
        if (step != null) row.step = step
        if (kills != null) row.kills = kills
        if (kills != null && t) row.progress = Math.round(Math.min(1, kills / t[2]) * 10000) / 100
      } else if (field === 'outfit' || field === 'storeOutfit') {
        const addons = (field === 'outfit' ? c.outfit[key] : c.storeOutfit?.[key]) ?? 0
        row.progress = addons
        row.status = outfitStatus(field === 'outfit' ? catalog : null, key, addons)
      } else if (field === 'quest' || field === 'questActive') {
        row.stage = field === 'quest' ? QUEST_DONE : QUEST_ACTIVE
        row.note = c.notes?.[`quest:${key}`] ?? null
      } else if (field === 'subquest') {
        row.stage = c.subquest?.[key] ?? QUEST_DONE
        row.note = c.notes?.[`subquest:${key}`] ?? null
        const lineId = catalog ? catalog.extraIndex.questLine.get(catalog.extraIndex.subquest.get(key)?.line ?? '')?.gid : undefined
        if (lineId != null) row.line = lineId
      } else if (field === 'animus') {
        row.stage = ANIMUS_UNLOCKED
      } else if (field === 'gemMods') {
        row.grade = c.gemMods?.[key] ?? 1
      } else if (field === 'charms') {
        row.stage = c.charms?.[key] ?? 1
      }
      if (added != null) row.added = added
      Object.assign(row, c.extra?.[section]?.[key])
      out.push(row)
    }
    // What we couldn't place, as it came (unless it's now tracked under the same name).
    for (const f of c.foreign?.[section] ?? []) if (!names.has(normalizeLookup(String(f.name ?? '')))) out.push(f as FileEntry)
    sections[section] = out
  }
  const ordered: CharacterFile['sections'] = {}
  for (const s of SECTIONS) ordered[s] = sections[s] ?? []
  for (const [section, rows] of Object.entries(c.foreign ?? {}))
    if (!(SECTIONS as readonly string[]).includes(section) && rows.length) (ordered as Record<string, FileEntry[]>)[section] = rows as FileEntry[]

  const {
    achievement: _a, bestiary: _b, bosstiary: _x, quest: _q, questActive: _qa, mount: _m, outfit: _o, title: _t,
    echo: _e, animus: _n, storeOutfit: _so, storeMount: _sm, charms: _c, gemMods: _gm, subquest: _sq, steps: _s, added: _d, kills: _k,
    notes: _no, foreign: _f, extra: _ex, ...details
  } = c
  return { version: 1, exported_at: new Date().toISOString(), ids: 'game', ...details, sections: ordered }
}

// ---- read ----------------------------------------------------------------------------------------

export function isCharacterFile(v: unknown): v is CharacterFile {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.version === 'number' && !!o.sections && typeof o.sections === 'object' && !Array.isArray(o.sections)
}

/** What a file holds, as `Character` fields (no id / name / dates: the caller decides those). */
type FileData = Pick<Character, 'achievement' | 'bestiary' | 'bosstiary' | 'quest' | 'mount' | 'outfit'> &
  Required<
    Pick<
      Character,
      | 'questActive' | 'title' | 'echo' | 'animus' | 'storeOutfit' | 'storeMount' | 'charms' | 'gemMods' | 'steps' | 'kills'
      | 'notes' | 'foreign' | 'extra' | 'added' | 'subquest'
    >
  >

type FileRead = {
  data: FileData
  /** The character details written on the file. */
  details: Partial<Character>
  /** Entries we couldn't match to the catalog (kept in `foreign`). */
  unmatched: { section: Section; name: string }[]
  /** Entries placed in the character. */
  matched: number
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** Reads a character file. Without the catalog only entries carrying `key` are placed. */
export function fromCharacterFile(file: CharacterFile, catalog: Catalog | null): FileRead {
  const look = catalog ? lookupFor(catalog) : null
  const data: FileData = {
    achievement: [], bestiary: [], bosstiary: [], quest: [], questActive: [], mount: [], outfit: {},
    title: [], echo: [], animus: [], storeOutfit: {}, storeMount: [], charms: {}, gemMods: {}, subquest: {},
    steps: {}, kills: {}, notes: {}, foreign: {}, extra: {}, added: {},
  }
  const unmatched: FileRead['unmatched'] = []
  let matched = 0
  // Another tracker's ids are its own (Draptor's Toad is 1, not race 262): match those by name.
  const ways = file.ids === 'game' ? (['key', 'id', 'name'] as const) : (['key', 'name'] as const)
  const keep = (section: Section, e: FileEntry) => (data.foreign[section] ??= []).push(e)
  const add = (list: string[], key: string) => {
    if (!list.includes(key)) list.push(key)
  }

  for (const { section, lists } of MAPPED) {
    for (const raw of file.sections[section] ?? []) {
      if (!raw || typeof raw !== 'object') continue
      const e = raw as FileEntry
      const name = typeof e.name === 'string' ? e.name : ''
      // The first list that knows it: by key, then id, then name.
      // Our files mark store items; try their list first (and without the catalog, only it).
      const order = e.store === true ? [...lists].reverse() : lists
      let hit: { field: Field; list: CatList; key: string } | undefined
      for (const how of ways) {
        for (const { field, list } of order) {
          let key: string | undefined
          if (how === 'key' && typeof e.key === 'string' && e.key && (look ? look.entry(list, e.key) : list === order[0]!.list))
            key = e.key
          if (how === 'id' && look && typeof e.id === 'number') key = look.byId(list, e.id)
          if (how === 'name' && look && name) key = look.byName(list, name)
          if (key) {
            hit = { field, list, key }
            break
          }
        }
        if (hit) break
      }
      if (!hit) {
        if (name) unmatched.push({ section, name })
        keep(section, e)
        continue
      }
      let { field } = hit
      const { list, key } = hit
      if (name) seenNames.set(`${list}:${key}`, name)
      // Listed but not had: kept as it came so a round trip loses nothing.
      if (field === 'quest') {
        if (e.stage === QUEST_ACTIVE) field = 'questActive'
        else if (e.stage !== QUEST_DONE) { keep(section, e); continue }
      }
      if (field === 'subquest' && e.stage !== QUEST_ACTIVE && e.stage !== QUEST_DONE) { keep(section, e); continue }
      if ((field === 'animus' || field === 'charms') && !(num(e.stage) ?? 0)) { keep(section, e); continue }
      if (field === 'bestiary' || field === 'bosstiary') {
        const kills = num(e.kills)
        let step = num(e.step)
        if (step == null && kills != null) {
          if (kills <= 0) { keep(section, e); continue }
          const t = thresholds(catalog, field, key)
          if (t) step = field === 'bestiary' ? bestiaryStepFromKills(kills, t) : bossStepFromKills(kills, t)
        }
        if (step != null) (data.steps[field] ??= {})[key] = Math.max(0, Math.min(STEP_MAX[field], Math.trunc(step)))
        if (kills != null) (data.kills[field] ??= {})[key] = kills
      }
      if (field === 'outfit') data.outfit[key] = (num(e.progress) ?? 0) & 3
      else if (field === 'storeOutfit') data.storeOutfit[key] = (num(e.progress) ?? 0) & 3
      else if (field === 'charms') data.charms[key] = Math.max(1, Math.min(3, Math.trunc(num(e.stage)!)))
      else if (field === 'gemMods') data.gemMods[key] = Math.max(1, Math.min(4, Math.trunc(num(e.grade) ?? 1)))
      else if (field === 'subquest') data.subquest[key] = e.stage as number
      else add(data[field], key)
      if ((field === 'quest' || field === 'questActive' || field === 'subquest') && typeof e.note === 'string' && e.note)
        data.notes[`${field === 'subquest' ? 'subquest' : 'quest'}:${key}`] = e.note
      const added = num(e.added)
      const metric = field === 'achievement' || field === 'bestiary' || field === 'bosstiary' || field === 'quest' || field === 'mount' || field === 'outfit' ? field : null
      if (added != null && metric) (data.added[metric] ??= {})[key] = added
      const rest = extraFields(field, e)
      if (rest) (data.extra[section] ??= {})[key] = rest
      matched++
    }
  }
  // A quest that is the only one of a tracked line is the line.
  if (catalog)
    for (const [key, stage] of Object.entries(data.subquest)) {
      const lineKey = catalog.extraIndex.subquest.get(key)?.line
      if (!lineKey || singleQuestOf(catalog, lineKey) !== key) continue
      // Kept on the line only, so there is one place to change it.
      add(stage === QUEST_DONE ? data.quest : data.questActive, lineKey)
      delete data.subquest[key]
      const note = data.notes[`subquest:${key}`]
      if (note) data.notes[`quest:${lineKey}`] ??= note
      delete data.notes[`subquest:${key}`]
    }
  data.questActive = data.questActive.filter((k) => !data.quest.includes(k))

  // Sections we don't know (something added since): kept whole, written back as they came.
  const known = new Set<string>(SECTIONS)
  for (const [section, rows] of Object.entries(file.sections ?? {}))
    if (!known.has(section) && Array.isArray(rows) && rows.length) data.foreign[section] = rows as ForeignEntry[]

  const { version: _v, exported_at: _x, ids: _i, sections: _s, ...details } = file
  return { data, details: details as Partial<Character>, unmatched, matched }
}

/** The file name for a character exported now (local time): `Name_YYYY-MM-DD_HHMMSSmmm_CharacterData.json`. */
export function characterFileName(name: string, at = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const day = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`
  const time = `${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}${p(at.getMilliseconds(), 3)}`
  return `${name.trim().replace(/\s+/g, '_')}_${day}_${time}_CharacterData.json`
}
