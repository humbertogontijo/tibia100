import { describe, expect, test } from 'bun:test'
import { decodeOutfitCode, encodeOutfitCode, type OutfitPreset } from './outfitCode'
import { coerceLook, lookToPreset, presetToLook, type CharacterLook } from './outfitLook'
import type { Catalog } from '../data/catalog'

const bytes = (code: string) => [...atob(code + '='.repeat((4 - (code.length % 4)) % 4))].map((c) => c.charCodeAt(0))

const preset: OutfitPreset = {
  name: 'Preset',
  outfit: { id: 1271, firstAddOn: true, secondAddOn: false, color: { head: 78, torso: 69, legs: 58, detail: 76 } },
  mount: { id: 368, color: { head: 0, torso: 132, legs: 19, detail: 94 } },
  summon: { id: 0 },
}

describe('outfit code', () => {
  test('colours encode as a CBOR map with sorted keys, base64 without padding', () => {
    const code = encodeOutfitCode({ kind: 'colors', colors: { head: 1, torso: 3, legs: 2, detail: 0 } })
    expect(code.endsWith('=')).toBe(false)
    const enc = (s: string) => [...s].map((c) => c.charCodeAt(0))
    // {detail: 0, head: 1, legs: 2, torso: 3}
    expect(bytes(code)).toEqual([
      0xa4,
      0x66, ...enc('detail'), 0x00,
      0x64, ...enc('head'), 0x01,
      0x64, ...enc('legs'), 0x02,
      0x65, ...enc('torso'), 0x03,
    ])
  })

  test('a full preset round-trips', () => {
    const code = encodeOutfitCode({ kind: 'preset', preset })
    expect(decodeOutfitCode(code)).toEqual({ kind: 'preset', preset })
    // Two-byte ids use the 0x19 head.
    expect(bytes(code)).toContain(0x19)
  })

  test('colours round-trip and out-of-range indices become 0', () => {
    const code = encodeOutfitCode({ kind: 'colors', colors: { head: 200, torso: 5, legs: 6, detail: 7 } })
    expect(decodeOutfitCode(code)).toEqual({ kind: 'colors', colors: { head: 0, torso: 5, legs: 6, detail: 7 } })
  })

  test('accepts padding, whitespace and unsorted keys; rejects other text', () => {
    const code = encodeOutfitCode({ kind: 'preset', preset })
    expect(decodeOutfitCode(`  ${code}==\n`)?.kind).toBe('preset')
    // {torso: 3, head: 1, legs: 2, detail: 0} in that order
    const raw = [0xa4, 0x65, ...'torso'.split('').map((c) => c.charCodeAt(0)), 3, 0x64, ...'head'.split('').map((c) => c.charCodeAt(0)), 1,
      0x64, ...'legs'.split('').map((c) => c.charCodeAt(0)), 2, 0x66, ...'detail'.split('').map((c) => c.charCodeAt(0)), 0]
    expect(decodeOutfitCode(btoa(String.fromCharCode(...raw)))).toEqual({
      kind: 'colors',
      colors: { head: 1, torso: 3, legs: 2, detail: 0 },
    })
    expect(decodeOutfitCode('hello world')).toBeNull()
    expect(decodeOutfitCode('')).toBeNull()
    expect(decodeOutfitCode(btoa('{"head":1}'))).toBeNull()
  })

  test('a preset missing a field is not a preset', () => {
    const { summon: _, ...rest } = preset
    expect(decodeOutfitCode(encodeOutfitCode({ kind: 'preset', preset: rest as OutfitPreset }))).toBeNull()
  })
})

describe('look ↔ preset', () => {
  const catalog = {
    outfit: [{ key: 'citizen', name: 'Citizen', male: 128, female: 136, addons: [0, 0, 0], holders: 1, type: null }],
  } as unknown as Catalog
  const look: CharacterLook = {
    outfit: 128,
    addons: 3,
    colors: { head: 1, torso: 2, legs: 3, detail: 4 },
    mount: 368,
    mountColors: { head: 5, torso: 6, legs: 7, detail: 8 },
    mounted: true,
  }

  test('round-trips', () => {
    expect(presetToLook(catalog, lookToPreset(look), look, 'male')).toEqual(look)
  })

  test("the other sex's looktype moves to the character's", () => {
    const female = { ...lookToPreset(look), outfit: { ...lookToPreset(look).outfit, id: 136 } }
    expect(presetToLook(catalog, female, look, 'male').outfit).toBe(128)
  })

  test('outfit 0 keeps the outfit; mount 0 unmounts but takes the mount colours', () => {
    const p = lookToPreset({ ...look, colors: { head: 9, torso: 9, legs: 9, detail: 9 }, mountColors: { head: 1, torso: 1, legs: 1, detail: 1 } })
    p.outfit.id = 0
    p.mount.id = 0
    const next = presetToLook(catalog, p, look, 'male')
    expect(next.outfit).toBe(128)
    expect(next.colors).toEqual(look.colors)
    expect(next.mounted).toBe(false)
    expect(next.mount).toBe(368)
    expect(next.mountColors).toEqual({ head: 1, torso: 1, legs: 1, detail: 1 })
  })

  test('coerceLook', () => {
    expect(coerceLook(look)).toEqual(look)
    expect(coerceLook({ outfit: 0 })).toBeUndefined()
    expect(coerceLook({ outfit: 128, mounted: true })).toMatchObject({ mount: 0, mounted: false, addons: 0 })
  })
})
