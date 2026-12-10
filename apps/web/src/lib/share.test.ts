import { describe, expect, test } from 'bun:test'
import { deflateSync, strToU8 } from 'fflate'
import { toBase64Url } from './base64url'
import { shareToFile } from './share'

const link = (payload: unknown) => `#${toBase64Url(deflateSync(strToU8(JSON.stringify(payload))))}`

describe('share links', () => {
  test('carry extra file fields in `d`', () => {
    const file = shareToFile(link({ v: 2, n: 'Alpha', d: { resets: 1 } }))!
    expect(file.name).toBe('Alpha')
    expect((file as Record<string, unknown>).resets).toBe(1)
  })

  test("`d` can't override the link's own fields", () => {
    const file = shareToFile(link({ v: 2, n: 'Alpha', d: { ids: 'local', version: 99, sections: 'oops', name: 'Mallory' } }))!
    expect(file.ids).toBe('game')
    expect(file.version).toBe(1)
    expect(file.name).toBe('Alpha')
    expect(file.sections).toEqual({})
  })

  test('a link that inflates past the cap reads as nothing', () => {
    const bomb = `#${toBase64Url(deflateSync(new Uint8Array(32 * 1024 * 1024), { level: 9 }))}`
    expect(shareToFile(bomb)).toBeNull()
  })
})
