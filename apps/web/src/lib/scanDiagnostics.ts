/**
 * A record of Cyclopedia reading, for debugging it on real captures: every step with its time and
 * the pictures that matter (the frames the window was searched in, each page cut out), downloaded
 * as one zip to hand back to whoever is tuning the reader.
 *
 * On in the dev server, or once a page is opened with `?scanDebug` (remembered for the tab). The
 * record lives for the whole tab, across openings of the dialog, until it's downloaded. Its steps
 * (not its pictures) outlive a reload, which is marked: a reload is how a live session gets lost.
 */
import { strToU8, zipSync } from 'fflate'

/** At most this many pictures of each kind are kept; later ones are only noted in the log. */
const MAX_PICTURES: Record<PictureKind, number> = { frame: 12, page: 120, screenshot: 30 }

export type PictureKind = 'frame' | 'page' | 'screenshot'
type Entry = { t: number; type: string } & Record<string, unknown>

/** Where the steps are kept across reloads of the tab; at most `KEPT` of the latest. */
const STORE_KEY = 'scanLog'
const KEPT = 3000

function restore(): { started: string; entries: Entry[] } | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    return raw ? (JSON.parse(raw) as { started: string; entries: Entry[] }) : null
  } catch {
    return null
  }
}

function enabled(): boolean {
  if (import.meta.env.DEV) return true
  try {
    if (new URLSearchParams(location.search).has('scanDebug')) sessionStorage.setItem('scanDebug', '1')
    return sessionStorage.getItem('scanDebug') === '1'
  } catch {
    return false
  }
}

export class ScanLog {
  private t0 = performance.now()
  private started = new Date().toISOString()
  private entries: Entry[] = []
  private saving: number | null = null

  /** Pick up the steps of the record a reload interrupted, if any. */
  constructor(fresh = false) {
    const before = fresh ? null : restore()
    if (!before?.entries.length) return
    this.started = before.started
    this.entries = before.entries
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    // Times restart from here; pictures taken before are gone.
    this.event('pageLoad', { at: new Date().toISOString(), navigation: nav?.type ?? null })
  }

  private save(): void {
    this.saving ??= window.setTimeout(() => this.flush(), 1000)
  }

  /** Keep the steps now (the page is going away). */
  flush(): void {
    if (this.saving != null) window.clearTimeout(this.saving)
    this.saving = null
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ started: this.started, entries: this.entries.slice(-KEPT) }))
    } catch {
      // Full or unavailable: the record just won't outlive a reload.
    }
  }
  private files: Promise<[string, Uint8Array] | null>[] = []
  private counts: Record<PictureKind, number> = { frame: 0, page: 0, screenshot: 0 }

  get size(): number {
    return this.entries.length
  }

  event(type: string, data: Record<string, unknown> = {}): void {
    this.entries.push({ t: Math.round(performance.now() - this.t0), type, ...data })
    this.save()
    notify()
  }

  /**
   * Keep a picture as PNG, copied now (the source may be reused or dropped). Returns its file name,
   * or null past the cap.
   */
  picture(kind: PictureKind, source: HTMLCanvasElement | HTMLImageElement): string | null {
    if (this.counts[kind] >= MAX_PICTURES[kind]) return null
    const n = ++this.counts[kind]
    const name = `${kind}s/${String(n).padStart(3, '0')}.png`
    const w = source instanceof HTMLImageElement ? source.naturalWidth : source.width
    const h = source instanceof HTMLImageElement ? source.naturalHeight : source.height
    const copy = document.createElement('canvas')
    copy.width = w
    copy.height = h
    copy.getContext('2d')!.drawImage(source, 0, 0)
    this.files.push(
      new Promise((resolve) =>
        copy.toBlob((b) => (b ? b.arrayBuffer().then((buf) => resolve([name, new Uint8Array(buf)]), () => resolve(null)) : resolve(null)), 'image/png'),
      ),
    )
    return name
  }

  /** Download everything as a zip, and start a fresh record. */
  async download(): Promise<void> {
    const files = (await Promise.all(this.files)).filter((f): f is [string, Uint8Array] => f != null)
    const env = {
      started: this.started,
      saved: new Date().toISOString(),
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio,
      screen: { width: screen.width, height: screen.height },
      imageCapture: 'ImageCapture' in window,
      build: import.meta.env.DEV ? 'dev' : import.meta.env.MODE,
    }
    const zip = zipSync({ 'log.json': strToU8(JSON.stringify({ env, entries: this.entries }, null, 1)), ...Object.fromEntries(files) }, { level: 0 })
    const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `cyclopedia-scan-${this.started.replace(/[:.]/g, '-')}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    if (this.saving != null) window.clearTimeout(this.saving)
    this.saving = null
    try {
      sessionStorage.removeItem(STORE_KEY)
    } catch {
      // Nothing kept.
    }
    current = new ScanLog(true)
    notify()
  }
}

let current: ScanLog | null = null
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => current?.flush())
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((fn) => fn())

/** Subscribe to the record growing or starting over. */
export function onScanLogChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** The tab's record, or null when diagnostics are off. */
export function scanLog(): ScanLog | null {
  if (!enabled()) return null
  current ??= new ScanLog()
  return current
}
