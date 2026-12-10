/**
 * Share a character without a backend: the character file (`data/characterFile.ts`), packed and
 * deflated, in the URL fragment (`/snapshot/local#<payload>`). Fragments never reach a server.
 *
 * The packed form is the file with short names and nothing that can be worked out again: sections
 * keep their entries in order, an entry is its catalog `key` (ids and names come back from the
 * catalog), or `{ k, …extras }` when it carries more (a step, kills, addons, a quest in progress, a
 * charm's stage, a store item's mark). Entries we can't place (`foreign`) travel as they came. `added` stamps are left
 * out: a link is a snapshot.
 */
import { deflateSync, strFromU8, strToU8 } from 'fflate'
import { fromBase64Url, inflateCapped, toBase64Url } from './base64url'
import {
  SECTIONS,
  fromCharacterFile,
  toCharacterFile,
  type CharacterFile,
  type FileEntry,
  type Section,
} from '../data/characterFile'
import { getCharacters, newCharacter, saveCharacter, type Character } from '../data/characters'
import { normalizeName } from '../data/lookup'
import { appUrl } from './paths'
import { coerceLook } from './outfitLook'

const VERSION = 2

/** Section → its short name in a link. */
const SHORT: Record<Section, string> = {
  achievements: 'a',
  bestiary: 'b',
  echo_wardens: 'e',
  bosstiary: 'x',
  charms: 'ch',
  gem_mods: 'gm',
  animus_mastery: 'am',
  mounts: 'm',
  outfits: 'o',
  quest_lines: 'ql',
  quests: 'q',
  titles: 't',
}

/** A packed entry: the key alone, the key with extras, or a foreign entry as it came (no `k`). */
type Packed = string | ({ k?: string } & Record<string, unknown>)

type Payload = {
  v: typeof VERSION
  n: string
  w?: string
  c?: string
  l?: number | null
  s?: 'f'
  /** Proven titles taken off (`titleOff`), showcase (`metric:key`), outfit-editor look. */
  to?: string[]
  sc?: string[]
  lk?: unknown
  /** tibia.com profile totals: achievement points, titles, when checked. */
  p?: [number | null, number | null, string]
  /** Map areas explored, and the map's area count then. */
  ma?: [number, number | null]
  /** The character's other details, as the file has them (promotion, charm expansion, …). */
  d?: Record<string, unknown>
} & Partial<Record<string, Packed[] | unknown>>

/** Entry fields a link drops: ids and names (from the catalog), what follows from the section. */
const DERIVED = new Set(['id', 'name', 'key', 'added', 'status', 'line'])

function pack(section: Section, e: FileEntry): Packed {
  if (typeof e.key !== 'string') return e
  const extra: Record<string, unknown> = {}
  for (const [f, v] of Object.entries(e)) {
    if (DERIVED.has(f) || v == null) continue
    // The usual stage is implied (a quest done, a mastery unlocked); progress follows from kills.
    if ((section === 'quests' || section === 'quest_lines' || section === 'animus_mastery') && f === 'stage' && v === 2) continue
    if ((section === 'bestiary' || section === 'bosstiary') && f === 'progress') continue
    extra[f] = v
  }
  return Object.keys(extra).length ? { k: e.key, ...extra } : e.key
}

function unpack(section: Section, p: Packed): FileEntry | null {
  if (typeof p === 'string') p = { k: p }
  if (!p || typeof p !== 'object') return null
  if (typeof p.k !== 'string') return p as FileEntry
  const { k, ...extra } = p
  const e: FileEntry = { id: null, name: '', key: k, ...extra }
  if ((section === 'quests' || section === 'quest_lines' || section === 'animus_mastery') && e.stage == null) e.stage = 2
  return e
}

/** File fields a link writes in short form, or leaves out (a link is a snapshot, not a record). */
const SHORTENED = new Set([
  'version', 'exported_at', 'ids', 'sections', 'id', 'source', 'createdAt', 'updatedAt',
  'name', 'world', 'vocation', 'level', 'sex', 'titleOff', 'showcase', 'look', 'profile', 'mapAreas', 'mapAreaTotal',
])

export function shareLink(c: Character): string {
  const file = toCharacterFile(c, null)
  const payload: Payload = { v: VERSION, n: c.name }
  if (c.world) payload.w = c.world
  if (c.vocation) payload.c = c.vocation
  if (c.level != null) payload.l = c.level
  if (c.sex === 'female') payload.s = 'f'
  if (c.titleOff?.length) payload.to = [...c.titleOff].sort()
  if (c.showcase?.length) payload.sc = c.showcase
  if (c.look) payload.lk = c.look
  if (c.profile) payload.p = [c.profile.achievementPoints, c.profile.titles, c.profile.checkedAt]
  if (c.mapAreas != null) payload.ma = [c.mapAreas, c.mapAreaTotal ?? null]
  // Every other detail as it is in the file, so new character fields travel without a format change.
  const rest: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(file)) if (!SHORTENED.has(k) && v != null) rest[k] = v
  if (Object.keys(rest).length) payload.d = rest
  for (const section of SECTIONS) {
    const entries = (file.sections[section] ?? []).map((e) => pack(section, e))
    // Sorted keys deflate better; foreign entries keep their order after them.
    entries.sort((a, b) => (typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b) : typeof a === 'string' ? -1 : typeof b === 'string' ? 1 : 0))
    if (entries.length) payload[SHORT[section]] = entries
  }
  const packed = deflateSync(strToU8(JSON.stringify(payload)), { level: 9 })
  return `${appUrl('snapshot/local')}#${toBase64Url(packed)}`
}

/**
 * A link's `d`: the file fields it carries as they are. Only the ones `shareLink` puts there: the
 * rest (format, ids, sections, the short fields) are the link's own and can't be overridden.
 */
function extraFields(d: unknown): Partial<CharacterFile> {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(d)) if (!SHORTENED.has(k) && v != null) out[k] = v
  return out as Partial<CharacterFile>
}

/** A share link's payload as a character file (game ids unknown: the link carries keys). */
export function shareToFile(fragment: string): CharacterFile | null {
  try {
    const p = JSON.parse(strFromU8(inflateCapped(fromBase64Url(fragment.replace(/^#/, ''))))) as Payload
    if (p.v !== VERSION || typeof p.n !== 'string') return null
    const sections: CharacterFile['sections'] = {}
    for (const section of SECTIONS) {
      const raw = p[SHORT[section]]
      if (!Array.isArray(raw)) continue
      sections[section] = raw.map((x) => unpack(section, x as Packed)).filter((e): e is FileEntry => e != null)
    }
    const file: CharacterFile = {
      version: 1,
      exported_at: new Date().toISOString(),
      ids: 'game',
      ...extraFields(p.d),
      name: p.n,
      world: typeof p.w === 'string' ? p.w : '',
      vocation: typeof p.c === 'string' ? p.c : '',
      level: typeof p.l === 'number' ? p.l : null,
      sex: p.s === 'f' ? 'female' : 'male',
      ...(Array.isArray(p.to) ? { titleOff: p.to.filter((x) => typeof x === 'string') } : {}),
      ...(Array.isArray(p.sc) ? { showcase: p.sc.filter((x) => typeof x === 'string').slice(0, 3) } : {}),
      ...(coerceLook(p.lk) ? { look: coerceLook(p.lk) } : {}),
      ...(Array.isArray(p.p) && typeof p.p[2] === 'string'
        ? { profile: { achievementPoints: p.p[0] ?? null, titles: p.p[1] ?? null, checkedAt: p.p[2] } }
        : {}),
      ...(Array.isArray(p.ma) && typeof p.ma[0] === 'number'
        ? { mapAreas: p.ma[0], ...(typeof p.ma[1] === 'number' ? { mapAreaTotal: p.ma[1] } : {}) }
        : {}),
      sections,
    }
    return file
  } catch {
    return null
  }
}

export function decodeShare(fragment: string): Character | null {
  const file = shareToFile(fragment)
  if (!file) return null
  const { data, details } = fromCharacterFile(file, null)
  return {
    ...newCharacter({ name: file.name!, ...details, source: { kind: 'shared', sharedAt: new Date().toISOString() } }),
    ...data,
  }
}

/**
 * Read a character from pasted text: a full share link, just its `#fragment`, or the bare payload.
 * Surrounding whitespace and line breaks (from chat apps wrapping long links) are ignored.
 */
export function parseShared(text: string): Character | null {
  const t = text.replace(/\s+/g, '')
  if (!t) return null
  const hash = t.lastIndexOf('#')
  return decodeShare(hash >= 0 ? t.slice(hash + 1) : t)
}

/** The saved shared copy of this character, if one exists (matched by name). */
export function savedCopyOf(shared: Character): Character | undefined {
  const key = normalizeName(shared.name)
  return getCharacters().find((c) => c.source.kind === 'shared' && normalizeName(c.name) === key)
}

/** Save a shared character to the list, replacing an earlier copy of the same character. */
export function saveShared(shared: Character): { character: Character; updated: boolean } {
  const existing = savedCopyOf(shared)
  const character = existing ? { ...shared, id: existing.id, createdAt: existing.createdAt } : shared
  saveCharacter(character)
  return { character, updated: existing != null }
}
