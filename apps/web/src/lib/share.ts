/**
 * Share a character without a backend: the whole record, deflated, in the URL fragment
 * (`/snapshot/local#<payload>`). Fragments never reach a server, and catalog keys are stable across data
 * updates, so links keep working.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { getCharacters, newCharacter, saveCharacter, type Character } from '../data/characters'
import { normalizeName } from '../data/lookup'
import { appUrl } from './paths'
import { coerceLook, type CharacterLook } from './outfitLook'

type Payload = {
  v: 1
  n: string
  w: string
  c: string
  l: number | null
  s: 'm' | 'f'
  a: string[]
  b: string[]
  x: string[]
  q: string[]
  m: string[]
  o: Record<string, number>
  /** Bestiary / bosstiary steps (added later; older links lack them). */
  bs?: Record<string, number>
  xs?: Record<string, number>
  /** Titles and Echo Wardens (added later). */
  t?: string[]
  /** Proven titles taken off (`titleOff`). */
  to?: string[]
  e?: string[]
  /** Animus Masteries. */
  am?: string[]
  /** Showcased rare things (`metric:key`). */
  sc?: string[]
  /** The look picked in the outfit editor. */
  lk?: CharacterLook
  /** tibia.com profile totals: achievement points, titles, when checked. */
  p?: [number | null, number | null, string]
}

function toB64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64Url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export function shareLink(c: Character): string {
  const payload: Payload = {
    v: 1,
    n: c.name,
    w: c.world,
    c: c.vocation,
    l: c.level,
    s: c.sex === 'female' ? 'f' : 'm',
    a: [...c.achievement].sort(),
    b: [...c.bestiary].sort(),
    x: [...c.bosstiary].sort(),
    q: [...c.quest].sort(),
    m: [...c.mount].sort(),
    o: c.outfit,
    bs: c.steps?.bestiary,
    xs: c.steps?.bosstiary,
    t: c.title?.length ? [...c.title].sort() : undefined,
    to: c.titleOff?.length ? [...c.titleOff].sort() : undefined,
    e: c.echo?.length ? [...c.echo].sort() : undefined,
    am: c.animus?.length ? [...c.animus].sort() : undefined,
    sc: c.showcase?.length ? c.showcase : undefined,
    lk: c.look,
    p: c.profile ? [c.profile.achievementPoints, c.profile.titles, c.profile.checkedAt] : undefined,
  }
  const packed = deflateSync(strToU8(JSON.stringify(payload)), { level: 9 })
  return `${appUrl('snapshot/local')}#${toB64Url(packed)}`
}

export function decodeShare(fragment: string): Character | null {
  try {
    const p = JSON.parse(strFromU8(inflateSync(fromB64Url(fragment.replace(/^#/, ''))))) as Payload
    if (p.v !== 1 || typeof p.n !== 'string') return null
    return newCharacter({
      name: p.n,
      world: p.w ?? '',
      vocation: p.c ?? '',
      level: p.l ?? null,
      sex: p.s === 'f' ? 'female' : 'male',
      source: { kind: 'shared', sharedAt: new Date().toISOString() },
      achievement: p.a ?? [],
      bestiary: p.b ?? [],
      bosstiary: p.x ?? [],
      quest: p.q ?? [],
      mount: p.m ?? [],
      outfit: p.o ?? {},
      steps: { bestiary: p.bs ?? {}, bosstiary: p.xs ?? {} },
      title: p.t ?? [],
      ...(p.to?.length ? { titleOff: p.to } : {}),
      echo: p.e ?? [],
      animus: p.am ?? [],
      ...(Array.isArray(p.sc) ? { showcase: p.sc.filter((x) => typeof x === 'string').slice(0, 3) } : {}),
      ...(coerceLook(p.lk) ? { look: coerceLook(p.lk) } : {}),
      ...(Array.isArray(p.p) && typeof p.p[2] === 'string'
        ? { profile: { achievementPoints: p.p[0] ?? null, titles: p.p[1] ?? null, checkedAt: p.p[2] } }
        : {}),
    })
  } catch {
    return null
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
