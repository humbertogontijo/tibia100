import { describe, expect, test } from 'bun:test'
import { exportSettings, importSettings } from './accountSettings'

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('account settings', () => {
  test('exports our settings and leaves out caches and page state', () => {
    const s = store({ 'tibia100.dreamScar': '{"Deslumbra":2}', 'ttf.notifications.v1': '{}', 'tibia100.boosted': 'cache', 'tibia100.tools.tab': 'x' })
    expect(exportSettings(s)).toEqual({ 'tibia100.dreamScar': '{"Deslumbra":2}', 'ttf.notifications.v1': '{}' })
  })

  test('imports only ours, replacing what this browser had', () => {
    const s = store({ 'tibia100.lang': 'en' })
    const n = importSettings({ 'tibia100.lang': 'pt', 'tibia100.boosted': 'x', 'ttf.theme': 3 }, s)
    expect(n).toBe(1)
    expect(Object.fromEntries(s.m)).toEqual({ 'tibia100.lang': 'pt' })
  })

  test('an export without settings (version 1) restores none', () => {
    expect(importSettings(undefined, store())).toBe(0)
  })
})
