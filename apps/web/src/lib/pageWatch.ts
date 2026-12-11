/**
 * Decides, frame by frame of a shared game window, when the Cyclopedia shows a page worth reading:
 * one that held still between two frames (so it's done drawing) and differs from the last page
 * read. Frames are compared as grey grids of the page (`Grid`) with its creatures left out (they
 * animate; see liveCapture), and by the page number under it (`Label`), which a turn always changes.
 */

/** A frame's Cyclopedia page shrunk to `GRID_W`×`GRID_H` grey cells. */
export type Grid = Uint8Array
/** The page number ("2 / 5") under the page, as `LABEL_W`×`LABEL_H` grey pixels. */
export type Label = Uint8Array

export const GRID_W = 192
export const GRID_H = 144
export const LABEL_W = 72
export const LABEL_H = 14

/** Grey levels a cell must move by to count as changed. */
const CELL_DELTA = 16
/*
 * Measured on real sessions (Cyclopedia at 674x506), creatures left out: frames of one page differ
 * in at most 0.11% of cells (the cursor); turning to the next page of a class, captions and "n / 3"
 * on a flat background, changes 1.35% or more; another class or the overview, far more. Bosstiary
 * pages of unknown bosses ("?") differ in nothing but their page number: the label tells those.
 */
/** Under this share of changed cells, two frames show the same thing. */
const STILL = 0.004
/** Over this share, a page differs from the one read before. */
export const NEW_PAGE = 0.006
/** Grey levels a label pixel must move by, and how many must, for another page number. */
const LABEL_DELTA = 60
const LABEL_PIXELS = 6

/** The share of cells that differ between two grids. */
export function changed(a: Grid, b: Grid): number {
  if (a.length !== b.length) return 1
  let n = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > CELL_DELTA) n++
  return n / a.length
}

/** Whether two page numbers differ (no label to compare: they don't). */
export function otherLabel(a: Label | null | undefined, b: Label | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  let n = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > LABEL_DELTA) n++
  return n >= LABEL_PIXELS
}

export class PageWatch {
  private prev: { g: Grid; label?: Label } | null = null
  private read: { g: Grid; label?: Label } | null = null
  /** The last frame's changed share against the frame before and the page read last (diagnostics). */
  last: { fromPrev: number | null; fromRead: number | null; label: boolean } = { fromPrev: null, fromRead: null, label: false }

  /** True when this frame should be read. */
  push(g: Grid, label?: Label): boolean {
    const fromPrev = this.prev && changed(this.prev.g, g)
    const fromRead = this.read && changed(this.read.g, g)
    const newLabel = !!this.read && otherLabel(this.read.label, label)
    this.last = { fromPrev, fromRead, label: newLabel }
    const still = fromPrev != null && fromPrev < STILL && !otherLabel(this.prev!.label, label)
    this.prev = { g, label }
    if (!still || (fromRead != null && fromRead <= NEW_PAGE && !newLabel)) return false
    this.read = { g, label }
    return true
  }

  /** Forget both frames: the window moved, so grids from before don't compare. */
  reset(): void {
    this.prev = null
    this.read = null
  }
}
