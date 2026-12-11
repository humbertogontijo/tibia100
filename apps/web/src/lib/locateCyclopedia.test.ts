import { describe, expect, test } from 'bun:test'
import { locateCyclopedia, type Pixels } from './cyclopediaScan'

/**
 * A client frame: a busy game view, and the Cyclopedia drawn like the client's (700 x 538 at
 * scale `s`, a light bevel along the top and left stopping a pixel short of the far corners) with
 * its top-left corner at (x, y).
 */
function frame(W: number, H: number, x: number, y: number, s = 0.75, ratio = 1): Pixels {
  const w = Math.round(700 * s)
  const h = Math.round(538 * s * ratio)
  const data = new Uint8ClampedArray(W * H * 4)
  const put = (px: number, py: number, v: [number, number, number]) => data.set([...v, 255], (py * W + px) * 4)
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) put(px, py, [(px * 7) % 200, 90, (py * 3) % 160])
  for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) put(px, py, [60, 60, 60])
  for (let px = x; px < x + w - 1; px++) put(px, y, [120, 120, 120])
  for (let py = y; py < y + h - 1; py++) put(x, py, [120, 120, 120])
  return { width: W, height: H, data }
}

describe('locateCyclopedia', () => {
  test('finds the window where the client opens it, and cuts its page by the layout', () => {
    // 525 x 404 at 0.75, centred across 1280.
    const r = locateCyclopedia(frame(1280, 720, 378, 158))
    expect(r).not.toBeNull()
    expect(r!.x0).toBeCloseTo(378 + 12 * 0.75, 0)
    expect(r!.y0).toBeCloseTo(158 + 30 * 0.75, 0)
    expect(r!.x1 - r!.x0).toBeCloseTo(674 * 0.75, 0)
    expect(r!.y1 - r!.y0).toBeCloseTo(506 * 0.75, 0)
  })

  test('at any scale (a Retina capture is twice the size)', () => {
    const r = locateCyclopedia(frame(2560, 1440, 580, 182, 2))
    expect(r).not.toBeNull()
    expect(r!.x1 - r!.x0).toBeCloseTo(674 * 2, 0)
  })

  test('allows for an OS title bar above the client', () => {
    expect(locateCyclopedia(frame(1280, 748, 378, 158 + 28))).not.toBeNull()
  })

  test('through video coding: the top line tinted by the game view above it', () => {
    const f = frame(1280, 720, 378, 158)
    for (let px = 450; px < 600; px++) f.data.set([138, 112, 100], (158 * 1280 + px) * 4)
    expect(locateCyclopedia(f)).not.toBeNull()
  })

  test('past a larger frame of other proportions around it', () => {
    const f = frame(1280, 720, 378, 158)
    const put = (px: number, py: number) => f.data.set([120, 120, 120, 255], (py * 1280 + px) * 4)
    for (let px = 140; px < 1140; px++) put(px, 100)
    for (let py = 100; py < 700; py++) put(140, py)
    const r = locateCyclopedia(f)
    expect(r).not.toBeNull()
    expect(r!.x0).toBeCloseTo(378 + 12 * 0.75, 0)
  })

  test("doesn't read a window dragged away, or another dialog", () => {
    expect(locateCyclopedia(frame(1280, 720, 100, 158))).toBeNull()
    expect(locateCyclopedia(frame(1280, 720, 430, 365, 0.6))).toBeNull()
    // Centred, but not the Cyclopedia's proportions.
    expect(locateCyclopedia(frame(1280, 720, 378, 200, 0.75, 0.7))).toBeNull()
  })
})
