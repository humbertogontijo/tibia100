import { describe, expect, test } from 'bun:test'
import { fileFromPayload } from './share'

describe('character payloads', () => {
  test('carry extra file fields in `d`', () => {
    const file = fileFromPayload({ v: 2, n: 'Alpha', d: { resets: 1 } })!
    expect(file.name).toBe('Alpha')
    expect((file as Record<string, unknown>).resets).toBe(1)
  })

  test("`d` can't override the payload's own fields", () => {
    const file = fileFromPayload({ v: 2, n: 'Alpha', d: { ids: 'local', version: 99, sections: 'oops', name: 'Mallory' } })!
    expect(file.ids).toBe('game')
    expect(file.version).toBe(1)
    expect(file.name).toBe('Alpha')
    expect(file.sections).toEqual({})
  })

  test('anything else reads as nothing', () => {
    expect(fileFromPayload(null)).toBeNull()
    expect(fileFromPayload({ v: 1, n: 'Alpha' })).toBeNull()
  })
})
