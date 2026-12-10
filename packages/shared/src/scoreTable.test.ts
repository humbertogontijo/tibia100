import { describe, expect, test } from 'bun:test'
import { SAMPLE_PARTS } from './completion'
import { percentileAt, percentileThresholds, scoreTableKey, scoreTableKeys } from './scoreTable'

describe('score table', () => {
  test('thresholds give the percentile ranking against every row gives', () => {
    let seed = 7
    const rand = () => ((seed = Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
    for (const n of [1, 2, 3, 7, 100, 999, 4321]) {
      // Coarse values so ties are common, as they are among real scores.
      const scores = Array.from({ length: n }, () => Math.round(rand() * 50) / 50).sort((a, b) => a - b)
      const t = percentileThresholds(scores)
      for (const s of [...scores, 0, 0.011, 0.5, 0.999, 1, 1.5]) {
        const below = scores.filter((x) => x < s).length
        expect(percentileAt(t, s)).toBe(Math.round((100 * below) / n))
      }
    }
  })

  test('a key per combination of categories and resets; none without a sample category', () => {
    const keys = scoreTableKeys()
    expect(keys.length).toBe(2 * (2 ** SAMPLE_PARTS.length - 1))
    expect(new Set(keys.map((k) => k.key)).size).toBe(keys.length)
    expect(scoreTableKey(['charm', 'boss'], false)).toBe(keys.find((k) => !k.resets && k.parts.join() === 'charm,boss')!.key)
    expect(scoreTableKey(['echo'], false)).toBeNull()
    // Echo Wardens drop out: auctions don't show them.
    expect(scoreTableKey(['charm', 'echo'], true)).toBe(scoreTableKey(['charm'], true))
  })
})
