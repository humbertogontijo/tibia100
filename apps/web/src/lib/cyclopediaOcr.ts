/**
 * Runs the Cyclopedia reader (`cyclopediaScan`) on a screenshot in the browser: crops the
 * Cyclopedia window, OCRs it with Tesseract (loaded on first use, with its language data from
 * jsDelivr). The kill bars' numbers are read by matching the client's font (./barKills).
 */
import type { Worker } from 'tesseract.js'
import type { Catalog } from '../data/catalog'
import { readBarKills } from './barKills'
import { killsFitStep, killsRangeFromBar, locateCyclopedia, scanPage, stepFromLabel, type OcrWord, type PageScan, type Pixels, type Rect } from './cyclopediaScan'

/** The crop is enlarged this much before OCR: the client's text is small. */
const OCR_SCALE = 3

let worker: Promise<Worker> | null = null

function getWorker(): Promise<Worker> {
  worker ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng'))
  worker.catch(() => {
    worker = null
  })
  return worker
}

export async function stopOcr() {
  const w = worker
  worker = null
  if (w) await (await w).terminate()
}

function canvas(width: number, height: number) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

function pixelsOf(c: HTMLCanvasElement): Pixels {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
  return { width: d.width, height: d.height, data: d.data }
}

/** Grey with the contrast stretched, which Tesseract reads the client's text best from. */
function greyStretch(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!
  const d = ctx.getImageData(0, 0, c.width, c.height)
  let lo = 255
  let hi = 0
  const g = new Uint8ClampedArray(d.width * d.height)
  for (let i = 0; i < g.length; i++) {
    const v = 0.299 * d.data[i * 4]! + 0.587 * d.data[i * 4 + 1]! + 0.114 * d.data[i * 4 + 2]!
    g[i] = v
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const k = hi > lo ? 255 / (hi - lo) : 1
  for (let i = 0; i < g.length; i++) d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = (g[i]! - lo) * k
  ctx.putImageData(d, 0, 0)
}

/** The Cyclopedia window in a whole screenshot (see `locateCyclopedia`), or null. */
function findWindow(image: HTMLImageElement): Rect | null {
  const all = canvas(image.naturalWidth, image.naturalHeight)
  all.getContext('2d')!.drawImage(image, 0, 0)
  return locateCyclopedia(pixelsOf(all))
}

/**
 * Reads one screenshot: the Cyclopedia window in it (found, or `crop` when the player marked it).
 * Null when the window can't be found.
 */
export async function scanScreenshot(catalog: Catalog, image: HTMLImageElement, crop?: Rect): Promise<PageScan | null> {
  crop ??= findWindow(image) ?? undefined
  if (!crop) return null
  const w = Math.max(1, Math.round(crop.x1 - crop.x0))
  const h = Math.max(1, Math.round(crop.y1 - crop.y0))
  const cut = canvas(w, h)
  cut.getContext('2d')!.drawImage(image, crop.x0, crop.y0, w, h, 0, 0, w, h)
  const pixels = pixelsOf(cut)

  const big = canvas(w * OCR_SCALE, h * OCR_SCALE)
  const bctx = big.getContext('2d')!
  bctx.imageSmoothingEnabled = true
  bctx.imageSmoothingQuality = 'high'
  bctx.drawImage(cut, 0, 0, big.width, big.height)
  greyStretch(big)

  const ocr = await getWorker()
  await ocr.setParameters({ tessedit_pageseg_mode: '11' as never, tessedit_char_whitelist: '' })
  const { data } = await ocr.recognize(big)
  const words: OcrWord[] = data.words.map((x) => ({
    text: x.text,
    conf: x.confidence,
    x0: x.bbox.x0 / OCR_SCALE,
    y0: x.bbox.y0 / OCR_SCALE,
    x1: x.bbox.x1 / OCR_SCALE,
    y1: x.bbox.y1 / OCR_SCALE,
  }))
  const page = scanPage(catalog, words, pixels)

  // "n / 3" labels the page pass missed: read each spot again as one line of digits.
  if (page.pendingSteps?.length) {
    await ocr.setParameters({ tessedit_pageseg_mode: '7' as never, tessedit_char_whitelist: '0123/?' })
    for (const p of page.pendingSteps) {
      const left = Math.max(0, Math.round(p.rect.x0 * OCR_SCALE))
      const top = Math.max(0, Math.round(p.rect.y0 * OCR_SCALE))
      const rectangle = {
        left,
        top,
        width: Math.min(big.width - left, Math.round((p.rect.x1 - p.rect.x0) * OCR_SCALE)),
        height: Math.min(big.height - top, Math.round((p.rect.y1 - p.rect.y0) * OCR_SCALE)),
      }
      const step = stepFromLabel((await ocr.recognize(big, { rectangle })).data.text)
      if (step != null) page.findings.push({ ...p.finding, step })
      else page.skipped.push(p.finding.name)
    }
  }

  for (const p of page.pendingKills) {
    const f = page.findings[p.finding]!
    const reads = readBarKills(pixels, p.rect)
    // The best match, or a near-best one when only that agrees with the bar's step; among those,
    // first one that also fits how far the bar's current segment is filled.
    const close = reads.filter((r) => r.error <= reads[0]!.error * 1.5 && killsFitStep(catalog, f.metric, f.key, f.step, r.kills))
    const range = killsRangeFromBar(catalog, f.metric, f.key, p.rect)
    const fit = close.find((r) => !range || (r.kills >= range[0] && r.kills <= range[1])) ?? close[0]
    if (fit) f.kills = fit.kills
  }
  return page
}
