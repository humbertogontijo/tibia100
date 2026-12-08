/**
 * The character file: how characters are stored (localStorage), backed up and exported. It is
 * Tibia Draptor's character export (`{ version, exported_at, sections }`, entries `{ id, name, … }`)
 * with our own fields written straight onto it: character details at the top, and per entry our
 * `key` plus what Draptor doesn't track (`step`, `added`, …). A Draptor file is the same thing
 * without our fields, so one reader handles both.
 *
 * `ids` says whose numbering `id` uses:
 * - `game`: the game's ids (achievement id, race id, male look type, mount look type, title id,
 *   quest log id; see the data pipeline's `gameIds.ts`). Ours. `null` where the game id isn't
 *   known (quests have none: only their quest line does, written as `line`).
 * - `draptor` (or absent, as in Draptor's own files): Tibia Draptor's ids.
 *
 * Reading prefers `key`, then `id`, then the name, so our files read without the catalog. Store
 * outfits and mounts share Draptor's `outfits` / `mounts` sections with the tracked ones (they go to
 * `storeOutfit` / `storeMount`). Quests live inside quest lines: `quest_lines` (ours) holds the
 * tracked lines (finished in `quest`, in progress in `questActive`), `quests` (Draptor's) the
 * quests inside them with their stage (`subquest`). A quest that is the only one of a tracked
 * line stands for the line: reading it sets the line, and Draptor's files write the line as it.
 * Charms carry their stage (`charms`). What we can't place (not in the
 * catalog, quests not started) is kept in `Character.foreign` and written back as it came; so are
 * the fields of placed entries that we don't use (`Character.extra`).
 *
 * Draptor's import goes by `id` alone (the name is ignored), and when replacing it skips a row that
 * lacks any field its own export writes, refusing the whole import unless told to ignore them. So a
 * `draptor` file always carries them all (see `fillForDraptor`).
 */
import { BESTIARY_KILLS, BOSS_KILLS, VERY_RARE_KILLS, asBossClass, asDifficulty } from '@tibia100/shared/completion'
import { STEP_MAX, normalizeLookup, type Catalog, type CreatureMetric, type ExtraList, type Metric } from './catalog'
import type { Character, ForeignEntry } from './characters'

export type IdScheme = 'game' | 'draptor'

export type FileEntry = ForeignEntry & {
  id: number | null
  name: string
  key?: string
  /** Bestiary / bosstiary: our step (see `STEP_MAX`). Draptor writes `kills` and `progress`. */
  step?: number
  kills?: number
  progress?: number
  /** Quests: 0 not started, 1 in progress, 2 completed. Animus: above 0 once unlocked. */
  stage?: number
  /** Outfits: Draptor's completeness (0 base, 1 some addons, 2 complete). */
  status?: number
  note?: string | null
  /** When it was added (epoch ms). */
  added?: number
  /** Ours: a store outfit / mount (an extra, see `Character.storeOutfit`). */
  store?: boolean
  /** Ours, quests: their quest line's game id (quest log id). */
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
  ids?: IdScheme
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

/**
 * The fields Draptor's replace import insists on, where we have nothing to say: the fewest kills
 * having the creature implies, Draptor's unused boss `stage`, no Soul Cores.
 */
function fillForDraptor(field: Field, row: FileEntry): void {
  if (field === 'bestiary' || field === 'bosstiary') {
    row.kills ??= 1
    row.progress ??= 0
    if (field === 'bosstiary') row.stage ??= 0
  } else if (field === 'animus') {
    row.soul_cores ??= 0
  }
}

// ---- catalog lookups ---------------------------------------------------------------------------

type Named = { key: string; name: string; gid?: number; did?: number }
type Lookup = {
  entry: (list: CatList, key: string) => Named | undefined
  byId: (scheme: IdScheme, list: CatList, id: number) => string | undefined
  byName: (list: CatList, name: string) => string | undefined
}

const lookups = new WeakMap<Catalog, Lookup>()

function lookupFor(catalog: Catalog): Lookup {
  let l = lookups.get(catalog)
  if (l) return l
  const isExtra = (list: CatList): list is ExtraList =>
    list === 'storeOutfit' || list === 'storeMount' || list === 'charm' || list === 'gemMod' || list === 'questLine' || list === 'subquest'
  const lists = (list: CatList): Named[] => (list === 'title' ? catalog.title : (catalog[list] as Named[]))
  const idMaps = new Map<string, Map<number, string>>()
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
    byId: (scheme, list, id) => {
      const k = `${scheme}:${list}`
      let m = idMaps.get(k)
      if (!m) {
        m = new Map()
        for (const e of lists(list)) {
          const v = scheme === 'game' ? e.gid : e.did
          if (v != null && !m.has(v)) m.set(v, e.key)
        }
        idMaps.set(k, m)
      }
      return m.get(id)
    },
    byName: (list, name) => {
      const n = normalizeLookup(name.replace(/\s*\(Mount\)$/i, '').replace(/ Outfit$/, ''))
      return list === 'title' || isExtra(list) ? namesOf(list).get(n) : catalog.byName[list].get(n)
    },
  }
  lookups.set(catalog, l)
  return l
}

/** Names of keys seen in stored files, for writing files before the catalog has loaded. */
const seenNames = new Map<string, string>()

/** The quest a tracked quest line consists of, when it is exactly one. */
export function singleQuestOf(catalog: Catalog, lineKey: string): string | undefined {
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

/** Kills to reach a creature's first, second and final stage (bestiary) or Prowess, Expertise and
 * Mastery (bosstiary); null when the catalog doesn't know its difficulty or class. */
export function killThresholds(catalog: Catalog | null, metric: CreatureMetric, key: string): readonly [number, number, number] | null {
  return thresholds(catalog, metric, key)
}

function thresholds(catalog: Catalog | null, metric: CreatureMetric, key: string): readonly [number, number, number] | null {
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

/** Fewest kills a creature's step implies, or null when its thresholds aren't known. */
export function minKillsAt(catalog: Catalog | null, metric: CreatureMetric, key: string, step: number): number | null {
  const t = thresholds(catalog, metric, key)
  return t ? killsAtStep(metric, t, step) : null
}

/** Fewest kills a step implies. */
function killsAtStep(metric: CreatureMetric, t: readonly [number, number, number], step: number): number {
  return metric === 'bestiary' ? ([0, 1, t[0], t[1], t[2]][step] ?? 0) : ([1, t[0], t[1], t[2]][step] ?? 1)
}

// ---- write ---------------------------------------------------------------------------------------

/** Outfit completeness as Draptor writes it. */
function outfitStatus(catalog: Catalog | null, key: string, addons: number): number {
  const rule = catalog?.index.outfit.get(key)?.addonRule
  const full = rule === 'none' || (rule === 'one' ? addons !== 0 : addons === 3)
  return full ? 2 : addons ? 1 : 0
}

/**
 * The character as a file. `draptor` writes Draptor's ids and leaves out what has none (Draptor
 * can't place it); `game` keeps everything (`id: null` when the game id isn't known).
 */
export function toCharacterFile(c: Character, catalog: Catalog | null, scheme: IdScheme = 'game'): CharacterFile {
  const look = catalog ? lookupFor(catalog) : null
  const sections: CharacterFile['sections'] = {}
  // Draptor has no quest lines: a tracked line that is a single quest goes as that quest.
  const asQuest = new Map<string, { stage: number; note?: string }>()
  if (scheme === 'draptor' && catalog)
    for (const [list, stage] of [[c.quest, QUEST_DONE], [c.questActive ?? [], QUEST_ACTIVE]] as const)
      for (const lineKey of list) {
        const only = singleQuestOf(catalog, lineKey)
        if (only && !c.subquest?.[only]) asQuest.set(only, { stage, note: c.notes?.[`quest:${lineKey}`] })
      }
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
        return [...Object.keys(c.subquest ?? {}), ...asQuest.keys()]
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
      // Draptor refuses an Echo Warden on a creature that can't be one (and the whole import with it).
      if (scheme === 'draptor' && field === 'echo' && catalog?.index.bestiary.get(key)?.noEcho) continue
      const e = look?.entry(list, key)
      const id = (scheme === 'game' ? e?.gid : e?.did) ?? null
      if (scheme === 'draptor' && id == null) continue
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
        row.stage = c.subquest?.[key] ?? asQuest.get(key)?.stage ?? QUEST_DONE
        row.note = c.notes?.[`subquest:${key}`] ?? asQuest.get(key)?.note ?? null
        const lineId = scheme === 'game' && catalog ? catalog.extraIndex.questLine.get(catalog.extraIndex.subquest.get(key)?.line ?? '')?.gid : undefined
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
      if (scheme === 'draptor') fillForDraptor(field, row)
      out.push(row)
    }
    // What we couldn't place, as it came (unless it's now tracked under the same name).
    for (const f of c.foreign?.[section] ?? []) if (!names.has(normalizeLookup(String(f.name ?? '')))) out.push(f as FileEntry)
    sections[section] = out
  }
  const ordered: CharacterFile['sections'] = {}
  for (const s of SECTIONS) {
    // Draptor's gem mod ids aren't known, and it refuses a file naming the section when its
    // Fragment Workshop is off for the account: leave it out of Draptor's files.
    if (scheme === 'draptor' && s === 'gem_mods' && !sections[s]?.length) continue
    // Quest lines are ours (Draptor's files have quests only).
    if (scheme === 'draptor' && s === 'quest_lines') continue
    ordered[s] = sections[s] ?? []
  }
  for (const [section, rows] of Object.entries(c.foreign ?? {}))
    if (!(SECTIONS as readonly string[]).includes(section) && rows.length) (ordered as Record<string, FileEntry[]>)[section] = rows as FileEntry[]

  const {
    achievement: _a, bestiary: _b, bosstiary: _x, quest: _q, questActive: _qa, mount: _m, outfit: _o, title: _t,
    echo: _e, animus: _n, storeOutfit: _so, storeMount: _sm, charms: _c, gemMods: _gm, subquest: _sq, steps: _s, added: _d, kills: _k,
    notes: _no, foreign: _f, extra: _ex, ...details
  } = c
  return { version: 1, exported_at: new Date().toISOString(), ids: scheme, ...details, sections: ordered }
}

// ---- read ----------------------------------------------------------------------------------------

export function isCharacterFile(v: unknown): v is CharacterFile {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.version === 'number' && !!o.sections && typeof o.sections === 'object' && !Array.isArray(o.sections)
}

/** What a file holds, as `Character` fields (no id / name / dates: the caller decides those). */
export type FileData = Pick<Character, 'achievement' | 'bestiary' | 'bosstiary' | 'quest' | 'mount' | 'outfit'> &
  Required<
    Pick<
      Character,
      | 'questActive' | 'title' | 'echo' | 'animus' | 'storeOutfit' | 'storeMount' | 'charms' | 'gemMods' | 'steps' | 'kills'
      | 'notes' | 'foreign' | 'extra' | 'added' | 'subquest'
    >
  >

export type FileRead = {
  data: FileData
  /** The character details written on the file (our files only). */
  details: Partial<Character>
  /** Entries we couldn't match to the catalog (kept in `foreign`). */
  unmatched: { section: Section; name: string }[]
  /** Entries placed in the character. */
  matched: number
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** Reads our files and Draptor's. Without the catalog only entries carrying `key` are placed. */
export function fromCharacterFile(file: CharacterFile, catalog: Catalog | null): FileRead {
  const scheme: IdScheme = file.ids === 'game' ? 'game' : 'draptor'
  const look = catalog ? lookupFor(catalog) : null
  const data: FileData = {
    achievement: [], bestiary: [], bosstiary: [], quest: [], questActive: [], mount: [], outfit: {},
    title: [], echo: [], animus: [], storeOutfit: {}, storeMount: [], charms: {}, gemMods: {}, subquest: {},
    steps: {}, kills: {}, notes: {}, foreign: {}, extra: {}, added: {},
  }
  const unmatched: FileRead['unmatched'] = []
  let matched = 0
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
      for (const how of ['key', 'id', 'name'] as const) {
        for (const { field, list } of order) {
          let key: string | undefined
          if (how === 'key' && typeof e.key === 'string' && e.key && (look ? look.entry(list, e.key) : list === order[0]!.list))
            key = e.key
          if (how === 'id' && look && typeof e.id === 'number') key = look.byId(scheme, list, e.id)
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
  // A quest that is the only one of a tracked line is the line (Draptor's files say no more).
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

  // Sections we don't know (something Draptor added since): kept whole, written back as they came.
  const known = new Set<string>(SECTIONS)
  for (const [section, rows] of Object.entries(file.sections ?? {}))
    if (!known.has(section) && Array.isArray(rows) && rows.length) data.foreign[section] = rows as ForeignEntry[]

  const { version: _v, exported_at: _x, ids: _i, sections: _s, ...details } = file
  return { data, details: details as Partial<Character>, unmatched, matched }
}

function mergeExtra(a: Character['extra'], b: NonNullable<Character['extra']>): NonNullable<Character['extra']> {
  const out: NonNullable<Character['extra']> = { ...a }
  for (const [section, byKey] of Object.entries(b)) out[section] = { ...out[section], ...byKey }
  return out
}

/** Add what a file proves to `c`. Only adds: lists are unioned, steps, kills and addons only go up. */
export function mergeFileData(c: Character, d: FileData): Character {
  const union = (a: string[] | undefined, b: string[]) => [...new Set([...(a ?? []), ...b])]
  const outfit = { ...c.outfit }
  for (const [k, a] of Object.entries(d.outfit)) outfit[k] = (outfit[k] ?? 0) | a
  const storeOutfit = { ...c.storeOutfit }
  for (const [k, a] of Object.entries(d.storeOutfit)) storeOutfit[k] = (storeOutfit[k] ?? 0) | a
  const charms = { ...c.charms }
  for (const [k, n] of Object.entries(d.charms)) charms[k] = Math.max(charms[k] ?? 0, n)
  const gemMods = { ...c.gemMods }
  for (const [k, n] of Object.entries(d.gemMods)) gemMods[k] = Math.max(gemMods[k] ?? 0, n)
  const subquest = { ...c.subquest }
  for (const [k, n] of Object.entries(d.subquest)) subquest[k] = Math.max(subquest[k] ?? 0, n)
  const quest = union(c.quest, d.quest)
  const steps: NonNullable<Character['steps']> = { ...c.steps }
  const kills: NonNullable<Character['kills']> = { ...c.kills }
  for (const m of ['bestiary', 'bosstiary'] as const) {
    steps[m] = { ...steps[m] }
    for (const [k, s] of Object.entries(d.steps[m] ?? {})) steps[m]![k] = Math.max(steps[m]![k] ?? 0, s)
    kills[m] = { ...kills[m] }
    for (const [k, n] of Object.entries(d.kills[m] ?? {})) kills[m]![k] = Math.max(kills[m]![k] ?? 0, n)
  }
  return {
    ...c,
    achievement: union(c.achievement, d.achievement),
    bestiary: union(c.bestiary, d.bestiary),
    bosstiary: union(c.bosstiary, d.bosstiary),
    quest,
    questActive: union(c.questActive, d.questActive).filter((k) => !quest.includes(k)),
    mount: union(c.mount, d.mount),
    outfit,
    storeOutfit,
    storeMount: union(c.storeMount, d.storeMount),
    charms,
    gemMods,
    subquest,
    title: union(c.title, d.title),
    echo: union(c.echo, d.echo),
    animus: union(c.animus, d.animus),
    steps,
    kills,
    notes: { ...c.notes, ...d.notes },
    // The file's view of what we can't track replaces the old one, section by section.
    foreign: { ...c.foreign, ...d.foreign },
    extra: mergeExtra(c.extra, d.extra),
  }
}

/** `Zero_Curse_2026-12-07_204852598_CharacterData.json` → `Zero Curse`; null when the name isn't there. */
export function nameFromCharacterFileName(fileName: string): string | null {
  const m = fileName.match(/^(.+?)_\d{4}-\d{2}-\d{2}_\d+_CharacterData(?:\s*\(\d+\))?\.json$/i)
  const name = m?.[1]?.replace(/_/g, ' ').trim()
  return name || null
}

/** Draptor's file name for a character exported now (local time, like Draptor). */
export function characterFileName(name: string, at = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const day = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`
  const time = `${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}${p(at.getMilliseconds(), 3)}`
  return `${name.trim().replace(/\s+/g, '_')}_${day}_${time}_CharacterData.json`
}
