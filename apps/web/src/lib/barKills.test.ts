import { describe, expect, test } from 'bun:test'
import { unzlibSync } from 'fflate'
import { readBarKills } from './barKills'
import { BAR_FIXTURES } from './barKills.fixtures'
import { GLYPHS } from './digitGlyphs'
import type { Pixels } from './cyclopediaScan'

function fixture(f: (typeof BAR_FIXTURES)[number]): Pixels {
  const rgb = unzlibSync(Uint8Array.from(atob(f.rgb), (c) => c.charCodeAt(0)))
  const data = new Uint8ClampedArray(f.width * f.height * 4)
  for (let i = 0; i < f.width * f.height; i++) {
    data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4)
    data[i * 4 + 3] = 255
  }
  return { width: f.width, height: f.height, data }
}

/** White text centred on a green bar, rendered at 4× and box-averaged down, like a scaled client. */
function synthetic(text: string, barW = 140, barH = 12): Pixels {
  const S = 4
  const k = 9 / 32 // 9px font: digits ~7px tall on screen
  const W = barW * S
  const H = barH * S
  const hi = new Float32Array(W * H)
  const advance = [...text].reduce((s, c) => s + GLYPHS[c]!.advance, 0) * k * S
  let pen = W / 2 - advance / 2
  for (const c of text) {
    const g = GLYPHS[c]!
    const scale = (k * S)
    for (let y = 0; y < g.rows.length * scale; y++)
      for (let x = 0; x < g.rows[0]!.length * scale; x++) {
        const v = Number(g.rows[Math.floor(y / scale)]![Math.floor(x / scale)]) / 9
        const X = Math.round(pen + x)
        const Y = Math.round(S * 2 + y)
        if (X >= 0 && X < W && Y >= 0 && Y < H) hi[Y * W + X] = Math.max(hi[Y * W + X]!, v)
      }
    pen += g.advance * scale
  }
  const data = new Uint8ClampedArray(barW * barH * 4)
  for (let y = 0; y < barH; y++)
    for (let x = 0; x < barW; x++) {
      let a = 0
      for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) a += hi[(y * S + dy) * W + x * S + dx]!
      a /= S * S
      // Segment separators at the thirds, as on the client's bar.
      const sep = x === Math.round(barW / 3) || x === Math.round((2 * barW) / 3)
      const bg = sep ? [150, 150, 150] : [0, 170, 0]
      const i = (y * barW + x) * 4
      data[i] = bg[0]! + (230 - bg[0]!) * a
      data[i + 1] = bg[1]! + (230 - bg[1]!) * a
      data[i + 2] = bg[2]! + (230 - bg[2]!) * a
      data[i + 3] = 255
    }
  return { width: barW, height: barH, data }
}

describe('readBarKills', () => {
  for (const f of BAR_FIXTURES)
    test(`reads ${f.name}'s ${f.kills} from a screenshot`, () => {
      expect(readBarKills(fixture(f), f.bar)[0]?.kills).toBe(f.kills)
    })

  for (const text of ['0', '9', '58', '1,000', '4,817', '12,345'])
    test(`reads a rendered ${text}`, () => {
      const img = synthetic(text)
      expect(readBarKills(img, { x0: 0, x1: img.width - 1, y0: 0, y1: img.height - 1 })[0]?.kills).toBe(Number(text.replace(',', '')))
    })

  test('finds nothing on a bare bar', () => {
    const img = synthetic('')
    expect(readBarKills(img, { x0: 0, x1: img.width - 1, y0: 0, y1: img.height - 1 })).toEqual([])
  })
})
