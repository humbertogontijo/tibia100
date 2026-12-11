/**
 * Frame handling shared by screenshots and a shared game window: find the Cyclopedia window where
 * the client opens it (`locateCyclopedia`), and cut it out to read (`readCyclopedia`).
 *
 * Players are asked to leave the window where it opens; a window dragged elsewhere isn't read. That
 * keeps finding it cheap and reliable, and lets a shared window be searched once and then reused.
 */
import { locateCyclopedia, type Pixels, type Rect } from './cyclopediaScan'

export function canvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

/** A 2D context set up for reading pixels back often. */
export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext('2d', { willReadFrequently: true })!
}

export function pixelsOf(c: HTMLCanvasElement): Pixels {
  const d = ctx2d(c).getImageData(0, 0, c.width, c.height)
  return { width: d.width, height: d.height, data: d.data }
}

/** A screenshot drawn into a canvas, to find the window in and cut it from. */
export function imageFrame(image: HTMLImageElement): HTMLCanvasElement {
  const c = canvas(image.naturalWidth, image.naturalHeight)
  ctx2d(c).drawImage(image, 0, 0)
  return c
}

/** Where the Cyclopedia window's content is in a frame, or null when it isn't where it opens. */
export function findCyclopedia(frame: HTMLCanvasElement): Rect | null {
  return locateCyclopedia(pixelsOf(frame))
}

/** The Cyclopedia window's content cut out of a frame. */
export function cutCyclopedia(frame: HTMLCanvasElement, r: Rect): HTMLCanvasElement {
  const w = Math.max(1, Math.round(r.x1 - r.x0))
  const h = Math.max(1, Math.round(r.y1 - r.y0))
  const page = canvas(w, h)
  ctx2d(page).drawImage(frame, r.x0, r.y0, w, h, 0, 0, w, h)
  return page
}
