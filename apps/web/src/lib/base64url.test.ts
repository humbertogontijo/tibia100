import { describe, expect, test } from 'bun:test'
import { deflateSync, strFromU8, strToU8 } from 'fflate'
import { fromBase64Url, inflateCapped, toBase64Url } from './base64url'

describe('base64url', () => {
  test('round-trips every byte value, URL-safe and unpadded', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i)
    const s = toBase64Url(bytes)
    expect(s).not.toMatch(/[+/=]/)
    expect([...fromBase64Url(s)]).toEqual([...bytes])
  })

  test('reads padded, plain and line-wrapped base64 too', () => {
    expect(strFromU8(fromBase64Url('aGk/\n'))).toBe('hi?')
    expect(strFromU8(fromBase64Url('aGk_'))).toBe('hi?')
    expect(strFromU8(fromBase64Url('aGk='))).toBe('hi')
  })
})

describe('inflateCapped', () => {
  test('inflates what fits', () => {
    const text = 'Tibia100 '.repeat(5000)
    expect(strFromU8(inflateCapped(deflateSync(strToU8(text))))).toBe(text)
  })

  test('throws on a payload that claims more than the cap, without inflating it all', () => {
    // ~64 MB of zeros deflates to ~64 KB.
    const bomb = deflateSync(new Uint8Array(64 * 1024 * 1024), { level: 9 })
    expect(() => inflateCapped(bomb, 1024 * 1024)).toThrow(/inflates past/)
  })

  test('an empty or broken payload throws like inflateSync', () => {
    expect(() => inflateCapped(strToU8('not deflate at all'))).toThrow()
  })
})
