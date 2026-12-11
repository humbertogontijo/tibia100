import { describe, expect, test } from 'bun:test'
import { effectiveLists } from './profileLists'
import { relayState } from './relayHealth'

const k = (c: string) => c.repeat(64)

describe('profile lists', () => {
  test('the profile adds follows and mutes', () => {
    const r = effectiveLists([k('a')], [k('b')], { pubkey: k('0'), at: 0, follows: [k('c')], mutes: [k('d')] })
    expect([...r.followed].sort()).toEqual([k('a'), k('c')])
    expect([...r.mutes].sort()).toEqual([k('b'), k('d')])
  })
  test("the site's own choice wins over the profile's", () => {
    const r = effectiveLists([k('a')], [k('b')], { pubkey: k('0'), at: 0, follows: [k('b')], mutes: [k('a')] })
    expect([...r.followed]).toEqual([k('a')])
    expect([...r.mutes]).toEqual([k('b')])
  })
  test('no profile lists: just the site’s', () => {
    const r = effectiveLists([k('a')], [], null)
    expect([...r.followed]).toEqual([k('a')])
    expect(r.mutes.size).toBe(0)
  })
})

describe('relay state', () => {
  test('never used, answering, down, skipped for posts', () => {
    expect(relayState({})).toBe('unused')
    expect(relayState({ okAt: 2, failAt: 1 })).toBe('ok')
    expect(relayState({ okAt: 1, failAt: 2 })).toBe('down')
    expect(relayState({ okAt: 2, expiry: false })).toBe('noExpiry')
  })
})
