/**
 * Runs the Cyclopedia reader (`cyclopediaScan`) in the browser on the Cyclopedia window cut from a
 * screenshot or a shared window's frame (./cyclopediaFrame): OCRs it with Tesseract (loaded on
 * first use, with its language data from jsDelivr). The kill bars' numbers are read by matching the
 * client's font (./barKills).
 */
import type { Worker } from 'tesseract.js'
import type { Catalog } from '../data/catalog'
import { readBarKills } from './barKills'
import { canvas, pixelsOf } from './cyclopediaFrame'
import { bossFromCaption, killsFitStep, killsRangeFromBar, scanPage, stepFromLabel, type OcrWord, type PageScan, type Pixels, type Rect } from './cyclopediaScan'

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

/** Grey under this is an "Unknown" monster's silhouette (pure black), not text or frame. */
const SILHOUETTE = 6

/**
 * Grey with the contrast stretched, which Tesseract reads the client's text best from. Silhouettes
 * are painted the page's usual grey first: a page of them otherwise throws off Tesseract's
 * thresholding, and it reads nothing on the page.
 */
function greyStretch(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!
  const d = ctx.getImageData(0, 0, c.width, c.height)
  const g = new Uint8ClampedArray(d.width * d.height)
  const counts = new Uint32Array(256)
  for (let i = 0; i < g.length; i++) {
    g[i] = 0.299 * d.data[i * 4]! + 0.587 * d.data[i * 4 + 1]! + 0.114 * d.data[i * 4 + 2]!
    counts[g[i]!]!++
  }
  let median = 0
  for (let n = 0; median < 255 && n + counts[median]! < g.length / 2; median++) n += counts[median]!
  let lo = 255
  let hi = 0
  for (let i = 0; i < g.length; i++) {
    if (g[i]! <= SILHOUETTE) g[i] = median
    lo = Math.min(lo, g[i]!)
    hi = Math.max(hi, g[i]!)
  }
  const k = hi > lo ? 255 / (hi - lo) : 1
  for (let i = 0; i < g.length; i++) d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = (g[i]! - lo) * k
  ctx.putImageData(d, 0, 0)
}

/**
 * Reads one Cyclopedia page: the window's content, as `cutCyclopedia` gives it. Also hands back
 * the page pass's OCR words, for diagnostics.
 */
/**
 * A line of grey text read alone: its box cut from `digits` (see `greyText`), black on white and
 * enlarged. Reads boss counts, and "n / 3" labels too blurred to read in color (a Retina window
 * shared at half size). The worker must be set to read one line.
 */
async function ocrGreyLine(ocr: Worker, digits: Pixels, r: Rect): Promise<string> {
  const x0 = Math.max(0, Math.floor(r.x0))
  const y0 = Math.max(0, Math.floor(r.y0) - 2)
  const w = Math.min(digits.width, Math.ceil(r.x1)) - x0
  const h = Math.min(digits.height, Math.ceil(r.y1) + 2) - y0
  if (w <= 0 || h <= 0) return ''
  const src = canvas(w, h)
  const sctx = src.getContext('2d')!
  const d = sctx.createImageData(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = 255 - digits.data[((y0 + y) * digits.width + x0 + x) * 4]!
      const i = (y * w + x) * 4
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v
      d.data[i + 3] = 255
    }
  sctx.putImageData(d, 0, 0)
  const K = 6
  const PAD = 16
  const out = canvas(w * K + PAD * 2, h * K + PAD * 2)
  const octx = out.getContext('2d')!
  octx.fillStyle = '#fff'
  octx.fillRect(0, 0, out.width, out.height)
  octx.imageSmoothingEnabled = true
  octx.drawImage(src, PAD, PAD, w * K, h * K)
  return (await ocr.recognize(out)).data.text.replace(/[\s,]/g, '')
}

/** The page with only its grey text (bright in every channel) kept, white on black. */
function greyText(img: Pixels): Pixels {
  const data = new Uint8ClampedArray(img.data.length)
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.min(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!) > 110 ? 255 : 0
    data[i] = data[i + 1] = data[i + 2] = v
    data[i + 3] = 255
  }
  return { width: img.width, height: img.height, data }
}

export async function readCyclopedia(catalog: Catalog, cut: HTMLCanvasElement): Promise<PageScan & { words: OcrWord[] }> {
  const w = cut.width
  const h = cut.height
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

  // A rect of the page read again as one line (of the characters last allowed).
  const reread = async (r: { x0: number; y0: number; x1: number; y1: number }) => {
    const left = Math.max(0, Math.round(r.x0 * OCR_SCALE))
    const top = Math.max(0, Math.round(r.y0 * OCR_SCALE))
    const rectangle = {
      left,
      top,
      width: Math.min(big.width - left, Math.round((r.x1 - r.x0) * OCR_SCALE)),
      height: Math.min(big.height - top, Math.round((r.y1 - r.y0) * OCR_SCALE)),
    }
    return (await ocr.recognize(big, { rectangle })).data.text
  }

  // Only the page's grey text, white on black (see `greyText`): made once, when first needed.
  let digits: Pixels | null = null

  // "n / 3" labels the page pass missed: read each spot again as one line of digits, in color, then
  // as grey text alone.
  if (page.pendingSteps?.length) {
    await ocr.setParameters({ tessedit_pageseg_mode: '7' as never, tessedit_char_whitelist: '0123/?' })
    for (const p of page.pendingSteps) {
      const text = await reread(p.rect)
      let step = stepFromLabel(text)
      if (step == null && text.replace(/\s+/g, '') !== '?') {
        digits ??= greyText(pixels)
        step = stepFromLabel(await ocrGreyLine(ocr, digits, p.rect))
      }
      if (step != null) page.findings.push({ ...p.finding, step })
      // "?": an "Unknown" cell whose caption the page pass missed. Never killed: nothing to read.
      else if (text.replace(/\s+/g, '') !== '?') page.skipped.push(p.finding.name)
    }
  }

  // Boss names the page pass missed: each title bar read again as one line.
  if (page.pendingNames?.length) {
    await ocr.setParameters({ tessedit_pageseg_mode: '7' as never, tessedit_char_whitelist: '' })
    for (const p of page.pendingNames) {
      const text = (await reread(p.rect)).trim()
      const key = text ? bossFromCaption(catalog, text, p.after) : null
      if (!key) {
        if (/[A-Za-z]{2}/.test(text)) page.skipped.push(text)
        continue
      }
      page.pendingKills.push({ finding: page.findings.length, rect: p.bar })
      page.findings.push({ metric: 'bosstiary', key, name: catalog.index.bosstiary.get(key)!.name, step: p.step })
    }
  }

  // Boss cards' counts are grey on the bar's colour (green, orange or dark): bright in every channel
  // where the bar is dark in one. Kept alone, white on black, they match the digits cleanly.
  if (page.pendingKills.some((p) => page.findings[p.finding]!.metric === 'bosstiary'))
    await ocr.setParameters({ tessedit_pageseg_mode: '7' as never, tessedit_char_whitelist: '0123456789' })
  for (const p of page.pendingKills) {
    const f = page.findings[p.finding]!
    if (f.metric === 'bosstiary') {
      digits ??= greyText(pixels)
      // The count's box is over the bar's middle third.
      const third = (p.rect.x1 - p.rect.x0) / 3
      const box = { ...p.rect, x0: Math.round(p.rect.x0 + third), x1: Math.round(p.rect.x1 - third) }
      const reads = readBarKills(digits, box)
      const fit = reads.find((r) => r.error <= reads[0]!.error * 1.5 && killsFitStep(catalog, f.metric, f.key, f.step, r.kills))
      if (fit) {
        // Matching tells how many digits there are (OCR can drop a lone one); OCR tells them
        // apart better (matching can take a 4 for a 1).
        const text = await ocrGreyLine(ocr, digits, box)
        const read = /^\d{1,6}$/.test(text) ? Number(text) : null
        f.kills = read != null && text.length === String(fit.kills).length && killsFitStep(catalog, f.metric, f.key, f.step, read) ? read : fit.kills
        continue
      }
    }
    const reads = readBarKills(pixels, p.rect)
    // The best match, or a near-best one when only that agrees with the bar's step; among those,
    // first one that also fits how far the bar's current segment is filled.
    const close = reads.filter((r) => r.error <= reads[0]!.error * 1.5 && killsFitStep(catalog, f.metric, f.key, f.step, r.kills))
    const range = killsRangeFromBar(catalog, f.metric, f.key, p.rect)
    const fit = close.find((r) => !range || (r.kills >= range[0] && r.kills <= range[1])) ?? close[0]
    if (fit) f.kills = fit.kills
  }
  return { ...page, words }
}
