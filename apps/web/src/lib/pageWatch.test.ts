import { describe, expect, test } from 'bun:test'
import { GRID_H, GRID_W, LABEL_H, LABEL_W, PageWatch, changed, type Grid, type Label } from './pageWatch'

/** A grid of one grey, with `cells` cells (from the start) set to another. */
function grid(base: number, cells = 0, other = 255 - base): Grid {
  const g = new Uint8Array(GRID_W * GRID_H).fill(base)
  g.fill(other, 0, cells)
  return g
}

const PAGE_A = grid(40)
const PAGE_B = grid(40, GRID_W * GRID_H * 0.3)
/** Page A with the cursor moved: 0.1% of cells. */
const PAGE_A_WIGGLE = grid(40, Math.floor(GRID_W * GRID_H * 0.001))
/** A page number: one grey, `n` pixels of another (the digits). */
const label = (n: number): Label => new Uint8Array(LABEL_W * LABEL_H).fill(60).fill(200, 0, n)

describe('changed', () => {
  test('counts cells that moved past the threshold', () => {
    expect(changed(PAGE_A, PAGE_A)).toBe(0)
    expect(changed(PAGE_A, PAGE_B)).toBeCloseTo(0.3, 2)
    expect(changed(PAGE_A, grid(50))).toBe(0)
  })
})

describe('PageWatch', () => {
  test('reads a page once it holds still, and only once', () => {
    const w = new PageWatch()
    expect(w.push(PAGE_A)).toBe(false)
    expect(w.push(PAGE_A)).toBe(true)
    expect(w.push(PAGE_A)).toBe(false)
    expect(w.push(PAGE_A_WIGGLE)).toBe(false)
  })

  test('waits for a new page to stop changing', () => {
    const w = new PageWatch()
    w.push(PAGE_A)
    w.push(PAGE_A)
    expect(w.push(grid(40, 900))).toBe(false)
    expect(w.push(grid(40, 1800))).toBe(false)
    expect(w.push(PAGE_B)).toBe(false)
    expect(w.push(PAGE_B)).toBe(true)
  })

  test('a turn to the next page of the class is a new page', () => {
    const next = grid(40, Math.floor(GRID_W * GRID_H * 0.0135))
    const w = new PageWatch()
    w.push(PAGE_A)
    w.push(PAGE_A)
    w.push(next)
    expect(w.push(next)).toBe(true)
  })

  test('a page that differs only in its number (unknown bosses) is a new page', () => {
    const w = new PageWatch()
    w.push(PAGE_A, label(20))
    expect(w.push(PAGE_A, label(20))).toBe(true)
    expect(w.push(PAGE_A, label(20))).toBe(false)
    w.push(PAGE_A, label(30))
    expect(w.push(PAGE_A, label(30))).toBe(true)
  })

  test('going back to the page read last reads nothing', () => {
    const w = new PageWatch()
    w.push(PAGE_A)
    w.push(PAGE_A)
    w.push(PAGE_B)
    w.push(PAGE_A)
    expect(w.push(PAGE_A)).toBe(false)
  })

  test('after a reset the page is read again', () => {
    const w = new PageWatch()
    w.push(PAGE_A)
    w.push(PAGE_A)
    w.reset()
    w.push(PAGE_A)
    expect(w.push(PAGE_A)).toBe(true)
  })
})
