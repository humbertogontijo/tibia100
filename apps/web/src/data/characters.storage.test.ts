import { afterAll, beforeAll, expect, test } from 'bun:test'

// A browser storage that can be made to refuse writes, as a full or blocked one does.
const stored = new Map<string, string>()
let refuse = false
const g = globalThis as Record<string, unknown>
const before = { localStorage: g.localStorage, window: g.window }

beforeAll(() => {
  g.localStorage = {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (refuse) throw new DOMException('full', 'QuotaExceededError')
      stored.set(k, v)
    },
    removeItem: (k: string) => void stored.delete(k),
  }
  g.window ??= { addEventListener() {}, removeEventListener() {} }
})

afterAll(() => {
  g.localStorage = before.localStorage
  g.window = before.window
})

test('a change the browser refused to save stays for the page, and the layout is told', async () => {
  const { getCharacters, newCharacter, saveCharacter } = await import('./characters')
  const { hasUnsavedChanges } = await import('./storageHealth')
  saveCharacter(newCharacter({ name: 'Alpha' }))
  expect(getCharacters().map((c) => c.name)).toEqual(['Alpha'])

  refuse = true
  saveCharacter(newCharacter({ name: 'Beta' }))
  expect(getCharacters().map((c) => c.name).sort()).toEqual(['Alpha', 'Beta'])
  // Storage still holds the last good save.
  expect(stored.get('ttf.characters.v3')).not.toContain('Beta')
  expect(hasUnsavedChanges()).toBe(true)

  refuse = false
  saveCharacter(newCharacter({ name: 'Gamma' }))
  expect(getCharacters().map((c) => c.name).sort()).toEqual(['Alpha', 'Beta', 'Gamma'])
  expect(stored.get('ttf.characters.v3')).toContain('Beta')
  expect(hasUnsavedChanges()).toBe(false)
})
