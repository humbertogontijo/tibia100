/**
 * Share a character without a backend: the whole record, deflated, in the URL fragment
 * (`/s#<payload>`). Fragments never reach a server, and catalog keys are stable across data
 * updates, so links keep working.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { newCharacter, type Character } from '../data/characters'
import { appUrl } from './paths'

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
  e?: string[]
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
    e: c.echo?.length ? [...c.echo].sort() : undefined,
  }
  const packed = deflateSync(strToU8(JSON.stringify(payload)), { level: 9 })
  return `${appUrl('s')}#${toB64Url(packed)}`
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
      echo: p.e ?? [],
    })
  } catch {
    return null
  }
}
