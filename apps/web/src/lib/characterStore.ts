import type { LocalCharacter } from './types'
import { emptyCharacter } from './types'

export type { LocalCharacter }

export const CHARACTERS_STORAGE_KEY = 'ttf.characters.v1'

type Listener = () => void

const EMPTY: LocalCharacter[] = []
const listeners = new Set<Listener>()
let snapshot: LocalCharacter[] = EMPTY
let snapshotRaw: string | null = null

function emit() {
  for (const l of listeners) l()
}

function readRaw(): LocalCharacter[] {
  try {
    const raw = localStorage.getItem(CHARACTERS_STORAGE_KEY)
    if (raw === snapshotRaw) return snapshot
    snapshotRaw = raw
    if (!raw) {
      snapshot = EMPTY
      return snapshot
    }
    const parsed = JSON.parse(raw) as unknown
    snapshot = Array.isArray(parsed) ? parsed.filter(isLocalCharacter) : EMPTY
    return snapshot
  } catch {
    snapshotRaw = null
    snapshot = EMPTY
    return snapshot
  }
}

function isLocalCharacter(v: unknown): v is LocalCharacter {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.id === 'string' && typeof o.name === 'string' && Array.isArray(o.achievementIds)
}

function writeAll(chars: LocalCharacter[]) {
  // Always publish a new array identity so subscribers re-render after in-place edits.
  const next = chars.slice()
  const raw = JSON.stringify(next)
  localStorage.setItem(CHARACTERS_STORAGE_KEY, raw)
  snapshotRaw = raw
  snapshot = next.length === 0 ? EMPTY : next
  emit()
}

export function subscribeCharacters(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function listCharacters(): LocalCharacter[] {
  return readRaw()
}

export function getCharacter(id: string): LocalCharacter | undefined {
  return readRaw().find((c) => c.id === id)
}

export function upsertCharacter(char: LocalCharacter): void {
  const chars = readRaw().slice()
  const idx = chars.findIndex((c) => c.id === char.id)
  const next = { ...char, updatedAt: new Date().toISOString() }
  if (idx >= 0) chars[idx] = next
  else chars.push(next)
  writeAll(chars)
}

export function deleteCharacter(id: string): void {
  writeAll(readRaw().filter((c) => c.id !== id))
}

export function exportCharactersJson(): string {
  return JSON.stringify(readRaw(), null, 2)
}

export function importCharactersJson(text: string, mode: 'merge' | 'replace' = 'merge'): LocalCharacter[] {
  const parsed = JSON.parse(text) as unknown
  const items = normalizeImport(parsed)
  if (mode === 'replace') {
    writeAll(items)
    return items
  }
  const byId = new Map(readRaw().map((c) => [c.id, c]))
  for (const c of items) byId.set(c.id, c)
  const merged = [...byId.values()]
  writeAll(merged)
  return merged
}

export function normalizeImport(parsed: unknown): LocalCharacter[] {
  if (Array.isArray(parsed)) {
    return parsed.map((item, i) => coerceCharacter(item, i))
  }
  return [coerceCharacter(parsed, 0)]
}

function coerceCharacter(raw: unknown, index: number): LocalCharacter {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid character at index ${index}`)
  }
  const o = raw as Record<string, unknown>
  const id =
    typeof o.id === 'string' && o.id.trim()
      ? o.id.trim()
      : crypto.randomUUID()
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : `Character ${index + 1}`
  return emptyCharacter({
    id,
    name,
    world: optionalString(o.world),
    vocation: optionalString(o.vocation),
    level: optionalNumber(o.level),
    sex: optionalString(o.sex),
    achievementIds: stringArray(o.achievementIds),
    bestiarySlugs: stringArray(o.bestiarySlugs),
    bosstiarySlugs: stringArray(o.bosstiarySlugs),
    questKeys: stringArray(o.questKeys),
    outfitSlugs: stringArray(o.outfitSlugs),
    mountIds: stringArray(o.mountIds),
    updatedAt:
      typeof o.updatedAt === 'string' && o.updatedAt ? o.updatedAt : new Date().toISOString(),
  })
}

function optionalString(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  return t || undefined
}

function optionalNumber(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return undefined
}

function stringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of v) {
    if (typeof item !== 'string') continue
    const t = item.trim()
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out
}