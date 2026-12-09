/**
 * Characters live only in this browser (localStorage). In memory, one record per character where
 * every category is a list of canonical catalog keys (see the data pipeline's `canon.ts`). Stored
 * and exported as character files (`characterFile.ts`: Tibia Draptor's layout, game ids).
 */
import { useSyncExternalStore } from 'react'
import { isCreatureMetric, METRICS, STEP_MAX, type Catalog, type CreatureMetric, type Metric } from './catalog'
import { outfitSides, questChoices, wornSide } from '../lib/questChoices'
import { coerceLook, type CharacterLook } from '../lib/outfitLook'
import { fromCharacterFile, isCharacterFile, toCharacterFile, type CharacterFile } from './characterFile'

export type Sex = 'male' | 'female'

/** A character-file entry we can't place (a charm, a store outfit, a quest in progress…). */
export type ForeignEntry = { [field: string]: unknown }

export type CharacterSource =
  | { kind: 'manual' }
  | { kind: 'bazaar'; auctionDate: string; auctionId: number }
  | { kind: 'shared'; sharedAt: string }

export type Character = {
  id: string
  name: string
  world: string
  vocation: string
  level: number | null
  sex: Sex
  source: CharacterSource
  achievement: string[]
  bestiary: string[]
  bosstiary: string[]
  /** Finished quest lines (they count toward the score). */
  quest: string[]
  /** Quest lines started but not finished (`quest` keys; never also in `quest`). */
  questActive?: string[]
  mount: string[]
  /** Outfit key → addons bitmask (0 = base only, 1 = first, 2 = second, 3 = both). */
  outfit: Record<string, number>
  /**
   * Extras, outside rarity and the score: store outfits (key → addons, as `outfit`), store mounts,
   * and charm key → stage (1-3).
   */
  storeOutfit?: Record<string, number>
  storeMount?: string[]
  charms?: Record<string, number>
  /** Fragment Workshop: gem mod key → grade (1–4). */
  gemMods?: Record<string, number>
  /** Quests inside quest lines (`Catalog.subquest` keys) → 1 in progress, 2 done. An extra: the
   * score counts quest lines (`quest`), not these. */
  subquest?: Record<string, number>
  /** Promoted vocation: 100 Minor Charm Echoes. */
  promoted?: boolean
  /** The store's Charm Expansion: every unlocked charm can be assigned at once. */
  charmExpansion?: boolean
  /** Outfits the player marked as out of reach (retired, or the other side of a quest): left
   * out of the score's outfit maximum and the planner. */
  unobtainable?: string[]
  /** Title keys (see `Catalog.title`). Older records lack it. */
  title?: string[]
  /** Titles the data proves (see `provenTitles`) that the player says the character doesn't have. */
  titleOff?: string[]
  /** Bestiary keys whose Echo Warden the character has defeated (one-time charm point bonus). */
  echo?: string[]
  /** Bestiary keys whose Animus Mastery the character has unlocked. */
  animus?: string[]
  /**
   * The rare things picked to show next to the name, as `metric:key` (at most 3). Unset: the
   * rarest ones are shown.
   */
  showcase?: string[]
  /** The look picked in the outfit editor. Unset: the rarest owned outfit is shown. */
  look?: CharacterLook
  profile?: TibiaProfile
  /**
   * Fully explored Cyclopedia map areas (Measuring Tibia). Filled from Observer when linked; used
   * to prove Dedicated Entrepreneur / Globetrotter (both temporary: a map expansion can revoke them).
   */
  mapAreas?: number
  /** Current map-area count from Observer `GetAreaData` (must stay in sync for temporary map titles). */
  mapAreaTotal?: number
  /**
   * Bestiary / bosstiary key → step (see `STEP_MAX`), for keys in those lists. A key without a
   * step (older records, auctions that didn't record steps) has progress at an unknown step.
   */
  steps?: Partial<Record<CreatureMetric, Record<string, number>>>
  /**
   * When each owned key was added (epoch ms), per metric. Maintained by `saveCharacter`; keys
   * from before this existed have no stamp (see `addedAt` for the fallback).
   */
  added?: Partial<Record<Metric, Record<string, number>>>
  /** Bestiary / bosstiary key → kill count, when a file said (Tibia Draptor tracks kills). */
  kills?: Partial<Record<CreatureMetric, Record<string, number>>>
  /** Notes from Tibia Draptor, by `metric:key` (quests only so far). */
  notes?: Record<string, string>
  /** Character-file entries we can't place (not in the catalog), by file section; written back as
   * they came. */
  foreign?: Record<string, ForeignEntry[]>
  /** Fields of placed entries that we don't use (a boss's Draptor `stage`, an Animus Mastery's
   * `soul_cores`…), by file section then key; written back as they came. */
  extra?: Record<string, Record<string, ForeignEntry>>
  createdAt: string
  updatedAt: string
}

export type ListMetric = Exclude<Metric, 'outfit'>

/**
 * Totals from the character's public tibia.com profile (via TibiaData). The score uses them
 * directly: they are live and exact, while the lists only know what was imported or ticked.
 */
export type TibiaProfile = {
  achievementPoints: number | null
  titles: number | null
  checkedAt: string
}

/** Profile totals older than this are refetched when the character is opened. */
export const PROFILE_MAX_AGE_MS = 6 * 3600_000

const KEY = 'ttf.characters.v3'
/** Before character files: the `Character` records themselves. Read once to migrate, then left. */
const LEGACY_KEY = 'ttf.characters.v2'

const EMPTY: Character[] = []
let snapshot: Character[] = EMPTY
let snapshotRaw: string | null | undefined
const listeners = new Set<() => void>()

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Set once the catalog loads: files then carry game ids and names (see `attachCatalog`). */
let catalogForFiles: Catalog | null = null

function decodeStored(raw: string): Character[] {
  const files = JSON.parse(raw) as unknown
  if (!Array.isArray(files)) return EMPTY
  return coerceList(files.filter(isCharacterFile).map((f) => fileToCharacter(f, catalogForFiles)))
}

function read(): Character[] {
  let raw = safeGet(KEY)
  if (raw == null) {
    const legacy = safeGet(LEGACY_KEY)
    if (legacy != null && legacy !== snapshotRaw) {
      // First run with character files: convert the old records once.
      try {
        const list = coerceList(JSON.parse(legacy))
        snapshotRaw = legacy
        snapshot = list.length ? list : EMPTY
        if (list.length) write(list)
      } catch {
        snapshotRaw = legacy
        snapshot = EMPTY
      }
      return snapshot
    }
    if (legacy != null) return snapshot
  }
  if (raw === snapshotRaw) return snapshot
  snapshotRaw = raw
  try {
    snapshot = raw ? decodeStored(raw) : EMPTY
  } catch {
    snapshot = EMPTY
  }
  return snapshot
}

function write(next: Character[]) {
  const raw = JSON.stringify(next.map((c) => toCharacterFile(c, catalogForFiles)))
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    /* quota / private mode: keep in memory for this session */
  }
  snapshotRaw = raw
  snapshot = next.length ? next : EMPTY
  for (const l of listeners) l()
}

/**
 * Called when the catalog loads. Stored files written before it lack game ids and names; rewrite
 * them once it's here.
 */
export function attachCatalog(catalog: Catalog): void {
  if (catalogForFiles === catalog) return
  catalogForFiles = catalog
  const all = read()
  const raw = JSON.stringify(all.map((c) => toCharacterFile(c, catalog)))
  // `exported_at` differs on every write; compare without it.
  const strip = (r: string | null) => r?.replace(/"exported_at":"[^"]*",/g, '')
  if (all.length && strip(raw) !== strip(safeGet(KEY))) write(all)
}

/** A character file → a `Character` (ours keep their id and details; others get new ones). */
export function fileToCharacter(file: CharacterFile, catalog: Catalog | null): Character {
  const { data, details } = fromCharacterFile(file, catalog)
  return { ...newCharacter({ name: '?', ...details }), ...data }
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) fn()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

export function useCharacters(): Character[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY)
}

export function useCharacter(id: string | undefined): Character | undefined {
  const all = useCharacters()
  return id ? all.find((c) => c.id === id) : undefined
}

export function getCharacters(): Character[] {
  return read()
}

export function getCharacter(id: string): Character | undefined {
  return read().find((c) => c.id === id)
}

// ---- the selected character ---------------------------------------------------------------------
// One character (or none) is selected for the whole site: the account menu picks it, and the
// character page, Today, Explore, Tools and the map all show it. It lives in localStorage, so it
// follows to every tab (a `storage` event switches the open ones too).

const ACTIVE_KEY = 'tibia100.activeChar'
/** Where earlier versions kept "the last character" (the character page's, Today's, the map's). */
const OLD_ACTIVE_KEYS = ['tibia100.lastChar', 'tibia100.brief.char', 'tibia100.mapCharacter']
const activeListeners = new Set<() => void>()

function readActiveId(): string {
  try {
    const id = localStorage.getItem(ACTIVE_KEY)
    if (id !== null) return id
    for (const k of OLD_ACTIVE_KEYS) {
      const old = localStorage.getItem(k)
      if (old) return old
    }
  } catch {
    /* storage blocked */
  }
  return memoryActive
}
/** The pick when storage is blocked: kept for this page load. */
let memoryActive = ''

/** Selects a character for the whole site; '' selects none. */
export function setActiveCharacter(id: string): void {
  memoryActive = id
  try {
    localStorage.setItem(ACTIVE_KEY, id)
    for (const k of OLD_ACTIVE_KEYS) localStorage.removeItem(k)
  } catch {
    /* storage blocked: memoryActive holds it */
  }
  for (const l of activeListeners) l()
}

function subscribeActive(fn: () => void) {
  activeListeners.add(fn)
  const onStorage = (e: StorageEvent) => {
    if (e.key === ACTIVE_KEY || e.key === null) fn()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    activeListeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

/** The selected character's id ('' for none), as stored: it may name one since deleted. */
export function useActiveCharacterId(): string {
  return useSyncExternalStore(subscribeActive, readActiveId, () => '')
}

/** The selected character, or null when none is (or it was deleted). */
export function useActiveCharacter(): Character | null {
  const id = useActiveCharacterId()
  const all = useCharacters()
  return (id && all.find((c) => c.id === id)) || null
}

const ownedKeys = (c: Character, m: Metric): string[] => (m === 'outfit' ? Object.keys(c.outfit) : c[m])

/**
 * Stamp keys that became owned since `prev` (or all of them for a new record) and drop stamps of
 * keys no longer owned. A new Char Bazaar character's keys are stamped with the auction date.
 */
function stampAdded(prev: Character | undefined, next: Character): Character['added'] {
  const now = Date.now()
  const base =
    !prev && next.source.kind === 'bazaar' ? Date.parse(`${next.source.auctionDate}T12:00:00Z`) || now : now
  const out: NonNullable<Character['added']> = {}
  for (const m of METRICS) {
    const had = prev ? new Set(ownedKeys(prev, m)) : null
    const old = next.added?.[m] ?? {}
    const stamps: Record<string, number> = {}
    for (const k of ownedKeys(next, m)) {
      if (old[k] != null) stamps[k] = old[k]
      else if (!had || !had.has(k)) stamps[k] = base
    }
    if (Object.keys(stamps).length) out[m] = stamps
  }
  return out
}

/** When a key was added to a character: its stamp, else the import/creation date. */
export function addedAt(c: Character, metric: Metric, key: string): number {
  const stamp = c.added?.[metric]?.[key]
  if (stamp != null) return stamp
  return Date.parse(c.source.kind === 'bazaar' ? `${c.source.auctionDate}T12:00:00Z` : c.createdAt) || 0
}

export function saveCharacter(c: Character): Character {
  const all = read()
  const i = all.findIndex((x) => x.id === c.id)
  const next = { ...c, added: stampAdded(i >= 0 ? all[i] : undefined, c), updatedAt: new Date().toISOString() }
  // A finished quest isn't in progress any more.
  if (next.questActive?.length) next.questActive = next.questActive.filter((k) => !next.quest.includes(k))
  write(i >= 0 ? all.map((x, j) => (j === i ? next : x)) : [...all, next])
  return next
}

export function updateCharacter(id: string, patch: (c: Character) => Character): void {
  const c = getCharacter(id)
  if (c) saveCharacter(patch(c))
}

export function deleteCharacter(id: string): void {
  write(read().filter((c) => c.id !== id))
}

export function newCharacter(init: Partial<Character> & { name: string }): Character {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    world: '',
    vocation: '',
    level: null,
    sex: 'male',
    source: { kind: 'manual' },
    achievement: [],
    bestiary: [],
    bosstiary: [],
    quest: [],
    mount: [],
    outfit: {},
    title: [],
    echo: [],
    animus: [],
    createdAt: now,
    updatedAt: now,
    ...init,
  }
}

/** Achievement points: the sum over the character's achievements (as tibia.com counts them). */
export function achievementPoints(c: Character, catalog: Catalog): number {
  let n = 0
  for (const k of c.achievement) n += catalog.index.achievement.get(k)?.points ?? 0
  return n
}

/** A bestiary / bosstiary key's step, or undefined when unknown. */
export function stepOf(c: Character, metric: CreatureMetric, key: string): number | undefined {
  return c.steps?.[metric]?.[key]
}

/** Whether the character has the entry complete: outfits with their addons aside, bestiary /
 * bosstiary at the last step; anything else just has to be there. */
export function hasComplete(c: Character, metric: Metric, key: string): boolean {
  if (isCreatureMetric(metric)) return c[metric].includes(key) && stepOf(c, metric, key) === STEP_MAX[metric]
  return metric === 'outfit' ? key in c.outfit : c[metric].includes(key)
}

/** Set (or with null, remove) a bestiary / bosstiary entry at a step. */
export function setStep(c: Character, metric: CreatureMetric, key: string, step: number | null): Character {
  const steps = { ...c.steps?.[metric] }
  if (step == null) delete steps[key]
  else steps[key] = Math.max(0, Math.min(STEP_MAX[metric], step))
  return { ...c, [metric]: toggleKey(c[metric], key, step != null), steps: { ...c.steps, [metric]: steps } }
}

/** Counted the way the bazaar statistics count (bestiary / bosstiary: completed only). */
export function ownedCount(c: Character, metric: Metric, catalog?: Catalog): number {
  if (isCreatureMetric(metric)) {
    return c[metric].filter((k) => stepOf(c, metric, k) === STEP_MAX[metric] && (!catalog || catalog.index[metric].has(k)))
      .length
  }
  const keys = metric === 'outfit' ? Object.keys(c.outfit) : c[metric]
  if (!catalog) return keys.length
  const index = catalog.index[metric]
  return keys.filter((k) => index.has(k)).length
}

export function toggleKey(list: string[], key: string, on?: boolean): string[] {
  const has = list.includes(key)
  const want = on ?? !has
  if (want === has) return list
  return want ? [...list, key] : list.filter((k) => k !== key)
}

// ---- backup -------------------------------------------------------------------------------

/** Every character as a character file, in one backup. */
export function exportBackup(catalog: Catalog | null): string {
  return JSON.stringify({ app: 'Tibia100', version: 3, characters: read().map((c) => toCharacterFile(c, catalog)) }, null, 1)
}

/** True for a backup made by `exportBackup` (or the version before character files). */
export function isBackup(v: unknown): boolean {
  const o = v as { app?: unknown; version?: unknown; characters?: unknown } | null
  return o?.app === 'Tibia100' && (o.version === 2 || o.version === 3) && Array.isArray(o.characters)
}

/** Accepts a backup made by `exportBackup`. Merges by id. */
export function importBackup(parsed: unknown, catalog: Catalog | null): number {
  if (!isBackup(parsed)) throw new Error('Not a Tibia100 backup')
  const o = parsed as { version: number; characters: unknown[] }
  const incoming = coerceList(
    o.version === 2 ? o.characters : o.characters.filter(isCharacterFile).map((f) => fileToCharacter(f, catalog)),
  )
  const byId = new Map(read().map((c) => [c.id, c]))
  for (const c of incoming) byId.set(c.id, c)
  write([...byId.values()])
  return incoming.length
}

// ---- coercion ------------------------------------------------------------------

function strList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))]
}

/** `{ key: n }` with n an integer in 0..max; undefined when empty. */
function numMap(v: unknown, max: number): Record<string, number> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>))
    if (typeof n === 'number' && Number.isInteger(n)) out[k] = Math.max(0, Math.min(max, n))
  return Object.keys(out).length ? out : undefined
}

function coerceSteps(v: unknown): Character['steps'] {
  const out: NonNullable<Character['steps']> = {}
  if (!v || typeof v !== 'object') return out
  for (const m of ['bestiary', 'bosstiary'] as const) {
    const raw = (v as Record<string, unknown>)[m]
    if (!raw || typeof raw !== 'object') continue
    const map: Record<string, number> = {}
    for (const [k, s] of Object.entries(raw as Record<string, unknown>))
      if (typeof s === 'number' && Number.isInteger(s)) map[k] = Math.max(0, Math.min(STEP_MAX[m], s))
    out[m] = map
  }
  return out
}

function coerceProfile(v: unknown): TibiaProfile | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.trunc(x) : null)
  if (typeof o.checkedAt !== 'string') return undefined
  return { achievementPoints: num(o.achievementPoints), titles: num(o.titles), checkedAt: o.checkedAt }
}

function coerceList(v: unknown): Character[] {
  if (!Array.isArray(v)) return []
  return v.map(coerce).filter((c): c is Character => c != null)
}

function coerceSource(v: unknown): CharacterSource {
  if (!v || typeof v !== 'object' || !('kind' in v)) return { kind: 'manual' }
  const o = v as Record<string, unknown>
  if (o.kind === 'shared') {
    return { kind: 'shared', sharedAt: typeof o.sharedAt === 'string' ? o.sharedAt : new Date().toISOString() }
  }
  if (o.kind === 'bazaar' && typeof o.auctionDate === 'string' && typeof o.auctionId === 'number' && o.auctionId > 0)
    return { kind: 'bazaar', auctionDate: o.auctionDate, auctionId: o.auctionId }
  return { kind: 'manual' }
}

function coerce(v: unknown): Character | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (!name) return null
  const outfit: Record<string, number> = {}
  if (o.outfit && typeof o.outfit === 'object' && !Array.isArray(o.outfit)) {
    for (const [k, a] of Object.entries(o.outfit as Record<string, unknown>)) {
      if (typeof a === 'number') outfit[k] = a & 3
    }
  }
  const source = coerceSource(o.source)
  const now = new Date().toISOString()
  return {
    id: typeof o.id === 'string' && o.id ? o.id : crypto.randomUUID(),
    name,
    world: typeof o.world === 'string' ? o.world : '',
    vocation: typeof o.vocation === 'string' ? o.vocation : '',
    level: typeof o.level === 'number' && Number.isFinite(o.level) ? o.level : null,
    sex: o.sex === 'female' ? 'female' : 'male',
    source,
    achievement: strList(o.achievement),
    bestiary: strList(o.bestiary),
    bosstiary: strList(o.bosstiary),
    quest: strList(o.quest),
    mount: strList(o.mount),
    outfit,
    title: strList(o.title),
    ...(strList(o.titleOff).length ? { titleOff: strList(o.titleOff) } : {}),
    echo: strList(o.echo),
    animus: strList(o.animus),
    ...(coerceProfile(o.profile) ? { profile: coerceProfile(o.profile) } : {}),
    ...(coerceLook(o.look) ? { look: coerceLook(o.look) } : {}),
    ...(strList(o.showcase).length ? { showcase: strList(o.showcase).slice(0, 3) } : {}),
    steps: coerceSteps(o.steps),
    ...(typeof o.mapAreas === 'number' && Number.isFinite(o.mapAreas) && o.mapAreas >= 0
      ? { mapAreas: Math.trunc(o.mapAreas) }
      : {}),
    ...(typeof o.mapAreaTotal === 'number' && Number.isFinite(o.mapAreaTotal) && o.mapAreaTotal > 0
      ? { mapAreaTotal: Math.trunc(o.mapAreaTotal) }
      : {}),
    ...(o.added && typeof o.added === 'object' ? { added: o.added as Character['added'] } : {}),
    ...(o.kills && typeof o.kills === 'object' ? { kills: o.kills as Character['kills'] } : {}),
    ...(strList(o.questActive).length ? { questActive: strList(o.questActive) } : {}),
    ...(numMap(o.storeOutfit, 3) ? { storeOutfit: numMap(o.storeOutfit, 3) } : {}),
    ...(strList(o.storeMount).length ? { storeMount: strList(o.storeMount) } : {}),
    ...(numMap(o.charms, 3) ? { charms: numMap(o.charms, 3) } : {}),
    ...(numMap(o.gemMods, 4) ? { gemMods: numMap(o.gemMods, 4) } : {}),
    ...(numMap(o.subquest, 2) ? { subquest: Object.fromEntries(Object.entries(numMap(o.subquest, 2)!).filter(([, n]) => n > 0)) } : {}),
    ...(o.promoted === true ? { promoted: true } : {}),
    ...(o.charmExpansion === true ? { charmExpansion: true } : {}),
    ...(strList(o.unobtainable).length ? { unobtainable: strList(o.unobtainable) } : {}),
    ...(o.notes && typeof o.notes === 'object' && Object.keys(o.notes).length ? { notes: o.notes as Character['notes'] } : {}),
    ...(o.foreign && typeof o.foreign === 'object' && Object.keys(o.foreign).length
      ? { foreign: o.foreign as Character['foreign'] }
      : {}),
    ...(o.extra && typeof o.extra === 'object' && Object.keys(o.extra).length ? { extra: o.extra as Character['extra'] } : {}),
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : now,
  }
}

/**
 * Add the outfits, mounts and finished quest lines the character's achievements prove (e.g. "Alpha Rider" → Alpha
 * Demonosaur, "Demonbane" → Demon Hunter with both addons; sex-specific ones like Ritualist use the
 * character's sex), plus the outfits every character starts with. Only adds, except below.
 *
 * Quests with sides (Dreamer's Challenge, In Service of Yalahar) keep every side's achievements
 * after a reset, but only the side done last gives its outfit. Where the achievements prove more
 * than one side, `outfitPicks` (choice id → side) says which. The worn side's outfit is added and
 * the other sides' are taken off (another outfit, or the other Yalaharian addon). With one side
 * held, that side is the worn one. With several and no pick, the side the character already
 * wears is kept and nothing is taken off; when it wears none (or both), no side's outfit is added.
 */
export function withAchievementUnlocks(
  catalog: Catalog,
  c: Character,
  outfitPicks: Record<string, number> = {},
): {
  next: Character
  mounts: number
  outfits: number
  quests: number
  /** Mount keys added. */
  addedMounts: string[]
  /** Outfits added or given more addons (`from` undefined: newly added). */
  addedOutfits: { key: string; from: number | undefined; to: number }[]
  /** Quest line keys added. */
  addedQuests: string[]
  /** Outfits taken off or lowered for a picked quest side (`to` undefined: removed). */
  removedOutfits: { key: string; from: number; to: number | undefined }[]
} {
  const have = new Set(c.achievement)
  const mount = new Set(c.mount)
  const addedMounts: string[] = []
  for (const m of catalog.mount)
    if (m.ach && have.has(m.ach) && !mount.has(m.key)) {
      mount.add(m.key)
      addedMounts.push(m.key)
    }
  const outfit = { ...c.outfit }
  // Outfit proofs from a quest side that isn't the worn one: `outfit key:achievement`.
  const skip = new Set<string>()
  const removedOutfits: { key: string; from: number; to: number | undefined }[] = []
  for (const ch of outfitSides(catalog, have, c.sex)) {
    if (!ch.held.length) continue
    // One side held: it's the worn one. More: the pick, else the side already worn.
    const sure = ch.held.length === 1 || outfitPicks[ch.id] != null
    const pick = ch.held.length === 1 ? ch.held[0]!.side : (outfitPicks[ch.id] ?? wornSide({ ...ch, sides: ch.held }, c.outfit))
    const keep = ch.held.find((s) => s.side === pick)
    const spec = questChoices(catalog).find((q) => q.id === ch.id)!
    for (const s of ch.sides) {
      if (s.side === keep?.side) continue
      for (const o of s.outfits) for (const a of spec.sides[s.side]!) skip.add(`${o.key}:${a}`)
      if (!keep || !sure) continue
      // The worn side is known: the other sides' outfits (or addons, for Yalaharian) come off.
      for (const o of s.outfits) {
        const from = outfit[o.key]
        if (from == null) continue
        const kept = keep.outfits.find((k) => k.key === o.key)
        const to = kept ? from & ~(o.addons & ~kept.addons) : undefined
        if (to === from) continue
        if (to == null) delete outfit[o.key]
        else outfit[o.key] = to
        removedOutfits.push({ key: o.key, from, to })
      }
    }
  }
  const addedOutfits: { key: string; from: number | undefined; to: number }[] = []
  for (const o of catalog.outfit) {
    let proven = o.default ? 0 : null
    for (const u of o.unlocks ?? [])
      if (have.has(u.ach) && (!u.sex || u.sex === c.sex) && !skip.has(`${o.key}:${u.ach}`)) proven = (proven ?? 0) | u.addons
    if (proven == null) continue
    const before = outfit[o.key]
    const after = (before ?? 0) | proven
    if (before !== after) {
      outfit[o.key] = after
      addedOutfits.push({ key: o.key, from: before, to: after })
    }
  }
  const quest = new Set(c.quest)
  const addedQuests: string[] = []
  for (const q of catalog.quest)
    if (!quest.has(q.key) && q.ach?.some((a) => have.has(a))) {
      quest.add(q.key)
      addedQuests.push(q.key)
    }
  const mounts = addedMounts.length
  const outfits = addedOutfits.length
  const quests = addedQuests.length
  const next =
    mounts || outfits || quests || removedOutfits.length ? { ...c, mount: [...mount], outfit, quest: [...quest] } : c
  return { next, mounts, outfits, quests, addedMounts, addedOutfits, addedQuests, removedOutfits }
}
