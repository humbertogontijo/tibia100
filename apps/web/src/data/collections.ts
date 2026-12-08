/**
 * Collections: goal lists a player makes, mixing anything the catalog has (achievements, creatures,
 * bosses, quest lines, outfits, mounts, titles) in named sections, each linked to one of their
 * characters whose progress its items show. Like characters, they live only in this browser (localStorage); a share link
 * carries one in the URL fragment for someone else to save a copy.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { useSyncExternalStore } from 'react'
import { STEP_MAX, isCreatureMetric, type Catalog, type Metric } from './catalog'
import { hasComplete, stepOf, type Character } from './characters'
import { ownedTitles } from '../lib/titles'
import { appUrl } from '../lib/paths'

export type CollectionKind = Metric | 'title'
export type CollectionItem = { kind: CollectionKind; key: string }
export type CollectionSection = { id: string; name: string; items: CollectionItem[] }
export type Collection = {
  id: string
  name: string
  description?: string
  sections: CollectionSection[]
  /** The character whose progress the items show (not carried by share links). */
  characterId?: string
  updatedAt: string
  /** Set on a copy saved from someone's link. */
  copiedAt?: string
}

export const COLLECTION_KINDS: CollectionKind[] = ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount', 'title']

const KEY = 'tibia100.collections.v1'
const EMPTY: Collection[] = []
let snapshot: Collection[] = EMPTY
let snapshotRaw: string | null | undefined
const listeners = new Set<() => void>()

const newId = () => Math.random().toString(36).slice(2, 10)

function coerceItem(v: unknown): CollectionItem | null {
  const i = v as CollectionItem
  return i && typeof i.key === 'string' && COLLECTION_KINDS.includes(i.kind) ? { kind: i.kind, key: i.key } : null
}

function coerce(v: unknown): Collection | null {
  const c = v as Collection
  if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || !Array.isArray(c.sections)) return null
  return {
    id: c.id,
    name: c.name,
    ...(typeof c.description === 'string' && c.description ? { description: c.description } : {}),
    sections: c.sections
      .filter((s) => s && Array.isArray(s.items))
      .map((s) => ({
        id: typeof s.id === 'string' ? s.id : newId(),
        name: typeof s.name === 'string' ? s.name : '',
        items: s.items.map(coerceItem).filter((i): i is CollectionItem => !!i),
      })),
    ...(typeof c.characterId === 'string' && c.characterId ? { characterId: c.characterId } : {}),
    updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date(0).toISOString(),
    ...(typeof c.copiedAt === 'string' ? { copiedAt: c.copiedAt } : {}),
  }
}

function read(): Collection[] {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    /* storage blocked */
  }
  if (raw === snapshotRaw) return snapshot
  snapshotRaw = raw
  try {
    const list = raw ? (JSON.parse(raw) as unknown[]) : []
    snapshot = Array.isArray(list) ? list.map(coerce).filter((c): c is Collection => !!c) : EMPTY
  } catch {
    snapshot = EMPTY
  }
  return snapshot
}

function write(next: Collection[]) {
  const raw = JSON.stringify(next)
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    /* quota / private mode: keep in memory for this session */
  }
  snapshotRaw = raw
  snapshot = next
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => e.key === KEY && l()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

export function useCollections(): Collection[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY)
}

export function useCollection(id: string | undefined): Collection | undefined {
  return useCollections().find((c) => c.id === id)
}

export function saveCollection(c: Collection): Collection {
  const next = { ...c, updatedAt: new Date().toISOString() }
  const all = read()
  write(all.some((x) => x.id === c.id) ? all.map((x) => (x.id === c.id ? next : x)) : [...all, next])
  return next
}

export function deleteCollection(id: string) {
  write(read().filter((c) => c.id !== id))
}

export function newCollection(name: string, sectionName: string, characterId?: string): Collection {
  return saveCollection({
    id: newId(),
    name,
    sections: [{ id: newId(), name: sectionName, items: [] }],
    ...(characterId ? { characterId } : {}),
    updatedAt: '',
  })
}

export function newSection(name: string): CollectionSection {
  return { id: newId(), name, items: [] }
}

// ---- progress -------------------------------------------------------------------------------------

/** Whether a character has an item done: creatures at their last step, the rest held. */
export function itemDone(catalog: Catalog, c: Character, item: CollectionItem, titles?: Set<string>): boolean {
  if (item.kind === 'title') return (titles ?? ownedTitles(catalog, c)).has(item.key)
  return hasComplete(c, item.kind, item.key)
}

/** A creature's step as a fraction of its last (partial credit in the bar), else done ? 1 : 0. */
export function itemProgress(catalog: Catalog, c: Character, item: CollectionItem, titles?: Set<string>): number {
  if (itemDone(catalog, c, item, titles)) return 1
  if (item.kind !== 'title' && isCreatureMetric(item.kind) && c[item.kind].includes(item.key)) {
    const step = stepOf(c, item.kind, item.key) ?? 0
    return step / STEP_MAX[item.kind]
  }
  return 0
}

export function itemName(catalog: Catalog, item: CollectionItem): string | null {
  if (item.kind === 'title') return catalog.titleIndex.get(item.key)?.name ?? null
  return (catalog.index[item.kind].get(item.key) as { name?: string } | undefined)?.name ?? null
}

// ---- share links ----------------------------------------------------------------------------------

const VERSION = 1
const SHORT: Record<CollectionKind, string> = { achievement: 'a', bestiary: 'b', bosstiary: 's', quest: 'q', outfit: 'o', mount: 'm', title: 't' }
const LONG = Object.fromEntries(Object.entries(SHORT).map(([k, v]) => [v, k])) as Record<string, CollectionKind>

type Payload = { v: number; n: string; d?: string; s: [string, string[]][] }

function toB64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64Url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}

export function encodeCollection(c: Collection): string {
  const payload: Payload = { v: VERSION, n: c.name, s: c.sections.map((s) => [s.name, s.items.map((i) => `${SHORT[i.kind]}:${i.key}`)]) }
  if (c.description) payload.d = c.description
  return toB64Url(deflateSync(strToU8(JSON.stringify(payload)), { level: 9 }))
}

export function collectionLink(c: Collection): string {
  return `${appUrl('collections/shared')}#${encodeCollection(c)}`
}

/** A shared collection from a link's fragment, not yet saved (no id). */
export function decodeCollection(fragment: string): Omit<Collection, 'id' | 'updatedAt'> | null {
  try {
    const p = JSON.parse(strFromU8(inflateSync(fromB64Url(fragment.replace(/^#/, ''))))) as Payload
    if (p.v !== VERSION || typeof p.n !== 'string' || !Array.isArray(p.s)) return null
    return {
      name: p.n,
      ...(typeof p.d === 'string' && p.d ? { description: p.d } : {}),
      sections: p.s.map(([name, items]) => ({
        id: newId(),
        name: String(name ?? ''),
        items: (Array.isArray(items) ? items : [])
          .map((s) => {
            const [kind, ...rest] = String(s).split(':')
            return LONG[kind!] ? { kind: LONG[kind!]!, key: rest.join(':') } : null
          })
          .filter((i): i is CollectionItem => !!i && !!i.key),
      })),
    }
  } catch {
    return null
  }
}

export function saveCopy(shared: Omit<Collection, 'id' | 'updatedAt'>, characterId?: string): Collection {
  return saveCollection({ ...shared, ...(characterId ? { characterId } : {}), id: newId(), updatedAt: '', copiedAt: new Date().toISOString() })
}

/** Whether two versions differ in anything the editor changes. */
export function sameCollection(a: Collection, b: Collection): boolean {
  const strip = ({ updatedAt: _u, ...rest }: Collection) => rest
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b))
}
