/**
 * Reads the kill count drawn over a Cyclopedia kill bar by matching it against the client's own
 * font, without OCR.
 *
 * The client centres `formatNumberWithThousandSeparators(kills)` on the bar in white Verdana Bold.
 * In screenshots the digits are only ~7px tall, which general OCR misreads, but they are crisp in
 * the darkest colour channel: the bar is a saturated colour (or dark grey when empty), the text is
 * near white. So we lift the text off the bar, then render each candidate string from
 * ./digitGlyphs at the matching size and position and keep the one that fits best.
 */
import { GLYPHS, GLYPH_BASELINE } from './digitGlyphs'
import type { Pixels, Rect } from './cyclopediaScan'

type Glyph = { advance: number; w: number; h: number; sat: Float64Array }

let glyphs: Record<string, Glyph> | null = null

/** Summed-area tables of the templates, so any (fractional) box of a glyph averages in O(1). */
function loadGlyphs(): Record<string, Glyph> {
  if (glyphs) return glyphs
  glyphs = {}
  for (const [c, g] of Object.entries(GLYPHS)) {
    const h = g.rows.length
    const w = g.rows[0].length
    const sat = new Float64Array((w + 1) * (h + 1))
    for (let y = 0; y < h; y++) {
      let row = 0
      for (let x = 0; x < w; x++) {
        row += Number(g.rows[y][x]) / 9
        sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row
      }
    }
    glyphs[c] = { advance: g.advance, w, h, sat }
  }
  return glyphs
}

/** Integral of the glyph over [0,x]×[0,y], for real x, y (bilinear within a cell is exact). */
function integral(g: Glyph, x: number, y: number): number {
  x = Math.max(0, Math.min(g.w, x))
  y = Math.max(0, Math.min(g.h, y))
  const x0 = Math.min(g.w - 1, Math.floor(x))
  const y0 = Math.min(g.h - 1, Math.floor(y))
  const fx = x - x0
  const fy = y - y0
  const W = g.w + 1
  const a = g.sat[y0 * W + x0]
  const b = g.sat[y0 * W + x0 + 1]
  const c = g.sat[(y0 + 1) * W + x0]
  const d = g.sat[(y0 + 1) * W + x0 + 1]
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy
}

/** Glyph coverage of the screen pixel (px, py) when the glyph's frame starts at (ox, oy), scaled by k. */
function coverage(g: Glyph, ox: number, oy: number, k: number, px: number, py: number): number {
  const sx0 = (px - ox) / k
  const sx1 = (px + 1 - ox) / k
  const sy0 = (py - oy) / k
  const sy1 = (py + 1 - oy) / k
  if (sx1 <= 0 || sy1 <= 0 || sx0 >= g.w || sy0 >= g.h) return 0
  const area = integral(g, sx1, sy1) - integral(g, sx0, sy1) - integral(g, sx1, sy0) + integral(g, sx0, sy0)
  return area / ((sx1 - sx0) * (sy1 - sy0))
}

/** How brightly white text stands out at each pixel around the bar, 0–1. */
export function textInk(img: Pixels, bar: Rect): { ink: Float32Array; x0: number; y0: number; w: number; h: number } {
  const x0 = Math.max(0, bar.x0)
  const x1 = Math.min(img.width - 1, bar.x1)
  const y0 = Math.max(0, bar.y0 - 2)
  const y1 = Math.min(img.height - 1, bar.y1 + 2)
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const v = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * img.width + x0 + x) * 4
      v[y * w + x] = Math.min(img.data[i], img.data[i + 1], img.data[i + 2])
    }
  // Background: a horizontal grey opening wider than any stroke, so it keeps the bar and drops the text.
  const R = 4
  const ero = new Float32Array(w * h)
  const bg = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = Infinity
      for (let d = -R; d <= R; d++) if (x + d >= 0 && x + d < w) m = Math.min(m, v[y * w + x + d])
      ero[y * w + x] = m
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = -Infinity
      for (let d = -R; d <= R; d++) if (x + d >= 0 && x + d < w) m = Math.max(m, ero[y * w + x + d])
      bg[y * w + x] = m
    }
  const ink = new Float32Array(w * h)
  let max = 0
  for (let i = 0; i < ink.length; i++) ink[i] = Math.max(0, v[i] - bg[i])
  // The segment separators are thin light lines through the bar's full height; digits are shorter.
  const barRows = bar.y1 - bar.y0 + 1
  for (let x = 0; x < w; x++) {
    let lit = 0
    for (let y = 0; y < h; y++) if (ink[y * w + x] > 25) lit++
    if (lit >= barRows * 0.9) for (let y = 0; y < h; y++) ink[y * w + x] = 0
  }
  for (let i = 0; i < ink.length; i++) max = Math.max(max, ink[i])
  // Too faint to be text (white on the bar lifts the darkest channel by well over 100).
  if (max < 60) return { ink: new Float32Array(w * h), x0, y0, w, h }
  for (let i = 0; i < ink.length; i++) ink[i] = Math.min(1, ink[i] / max)
  return { ink, x0, y0, w, h }
}

/** `1234` → `1,234`, as the client groups it. */
const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export type KillsRead = { kills: number; error: number }

/**
 * Candidate counts for the number centred on `bar`, best first. `error` is the mean squared
 * difference between the screenshot and the rendered number (0 = identical).
 */
export function readBarKills(img: Pixels, bar: Rect): KillsRead[] {
  const G = loadGlyphs()
  const { ink, x0, w, h } = textInk(img, bar)
  let bx0 = w, bx1 = -1, by0 = h, by1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (ink[y * w + x] > 0.4) {
        bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x)
        by0 = Math.min(by0, y); by1 = Math.max(by1, y)
      }
  if (bx1 < 0) return []
  const inkW = bx1 - bx0 + 1
  const inkH = by1 - by0 + 1
  const cx = (bar.x0 + bar.x1 + 1) / 2 - x0
  const digitAdvance = G['0'].advance

  const best = new Map<number, number>()
  const render = (chars: string, ox: number, oy: number, k: number) => {
    const out = new Float32Array(w * h)
    let pen = ox
    for (const c of chars) {
      const g = G[c]
      const from = Math.max(0, Math.floor(pen))
      const to = Math.min(w, Math.ceil(pen + g.w * k))
      for (let y = 0; y < h; y++)
        for (let x = from; x < to; x++) out[y * w + x] = Math.min(1, out[y * w + x] + coverage(g, pen, oy, k, x, y))
      pen += g.advance * k
    }
    return out
  }

  for (let digits = 1; digits <= 6; digits++) {
    const shape = grouped('9'.repeat(digits))
    const advance = [...shape].reduce((s, c) => s + G[c].advance, 0)
    // Height of the digits on screen (the comma hangs below, so the ink can be taller).
    for (let hd = inkH * 0.7; hd <= inkH + 1; hd += 0.25) {
      const k = hd / GLYPH_BASELINE
      if (Math.abs(advance * k - inkW) > digitAdvance * k * 1.2) continue
      for (let dy = -0.75; dy <= 0.75; dy += 0.25) {
        const oy = by0 + dy
        for (let dx = -1.5; dx <= 1.5; dx += 0.25) {
          const ox = cx - (advance * k) / 2 + dx
          // Pick each digit on its own over its own columns, then score the whole string.
          let pen = ox
          let text = ''
          for (const c of shape) {
            const g = G[c]
            if (c === ',') { text += c; pen += g.advance * k; continue }
            const from = Math.max(0, Math.floor(pen))
            const to = Math.min(w, Math.ceil(pen + g.advance * k))
            let pick = '0', pickErr = Infinity
            for (let d = text === '' && digits > 1 ? 1 : 0; d <= 9; d++) {
              const gd = G[String(d)]
              let err = 0
              for (let y = 0; y < h; y++)
                for (let x = from; x < to; x++) {
                  const e = ink[y * w + x] - coverage(gd, pen, oy, k, x, y)
                  err += e * e
                }
              if (err < pickErr) { pickErr = err; pick = String(d) }
            }
            text += pick
            pen += g.advance * k
          }
          const out = render(text, ox, oy, k)
          let err = 0
          for (let i = 0; i < out.length; i++) err += (ink[i] - out[i]) ** 2
          const kills = Number(text.replaceAll(',', ''))
          err /= out.length
          if (err < (best.get(kills) ?? Infinity)) best.set(kills, err)
        }
      }
    }
  }
  return [...best].map(([kills, error]) => ({ kills, error })).sort((a, b) => a.error - b.error)
}
