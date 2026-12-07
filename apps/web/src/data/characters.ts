/**
 * Characters live only in this browser (localStorage). One record per character; every
 * category is a list of canonical catalog keys (see the data pipeline's `canon.ts`).
 */
import { useSyncExternalStore } from 'react'
import { isCreatureMetric, STEP_MAX, type Catalog, type CreatureMetric, type Metric } from './catalog'
import { outfitSides, questChoices, wornSide } from '../lib/questChoices'
import { coerceLook, type CharacterLook } from '../lib/outfitLook'

export type Sex = 'male' | 'female'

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
  quest: string[]
  mount: string[]
  /** Outfit key → addons bitmask (0 = base only, 1 = first, 2 = second, 3 = both). */
  outfit: Record<string, number>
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

const KEY = 'ttf.characters.v2'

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

function read(): Character[] {
  const raw = safeGet(KEY)
  if (raw === snapshotRaw) return snapshot
  snapshotRaw = raw
  try {
    snapshot = raw ? coerceList(JSON.parse(raw)) : EMPTY
  } catch {
    snapshot = EMPTY
  }
  return snapshot
}

function write(next: Character[]) {
  const raw = JSON.stringify(next)
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    /* quota / private mode: keep in memory for this session */
  }
  snapshotRaw = raw
  snapshot = next.length ? next : EMPTY
  for (const l of listeners) l()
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

const METRIC_KEYS: Metric[] = ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount']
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
  for (const m of METRIC_KEYS) {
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

/** How many tracked entries the character has (keys the catalog no longer lists, such as store
 * outfits/mounts saved before they were dropped, aren't counted). */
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

export function exportBackup(): string {
  return JSON.stringify({ app: 'tibia100', version: 2, characters: read() }, null, 2)
}

/** Accepts a backup made by `exportBackup`. Merges by id. */
export function importBackup(text: string): number {
  const parsed = JSON.parse(text) as { app?: unknown; version?: unknown; characters?: unknown } | null
  if (parsed?.app !== 'tibia100' || parsed.version !== 2 || !Array.isArray(parsed.characters))
    throw new Error('Not a tibia100 backup')
  const incoming = coerceList(parsed.characters)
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
    steps: coerceSteps(o.steps),
    ...(typeof o.mapAreas === 'number' && Number.isFinite(o.mapAreas) && o.mapAreas >= 0
      ? { mapAreas: Math.trunc(o.mapAreas) }
      : {}),
    ...(typeof o.mapAreaTotal === 'number' && Number.isFinite(o.mapAreaTotal) && o.mapAreaTotal > 0
      ? { mapAreaTotal: Math.trunc(o.mapAreaTotal) }
      : {}),
    ...(o.added && typeof o.added === 'object' ? { added: o.added as Character['added'] } : {}),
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
