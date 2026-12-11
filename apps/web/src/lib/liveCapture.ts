/**
 * Reads the Cyclopedia from a shared game window instead of screenshots: the player shares the
 * Tibia client's window once (./shareWindow), and `watchWindow` hands over each new page as it
 * settles (see `PageWatch`), cut to the Cyclopedia window, ready for `readCyclopedia`. Frames go
 * through the same finding and cutting as screenshots (./cyclopediaFrame).
 *
 * The window stays where the client opens it, so it's searched for only until the first frame that
 * shows it; after that, each frame costs a small grid of the window's area, and only a page about to
 * be read is checked for the window again (searched for afresh when it's gone).
 *
 * Frames come from `ImageCapture.grabFrame` where the browser has it (Chrome, Edge), which keeps
 * working while the tab is hidden; elsewhere from a video element. A hidden tab's timers slow to
 * about once a second, so pages are picked up a little slower while the player is in the game.
 */
import { canvas, ctx2d, cutCyclopedia, findCyclopedia } from './cyclopediaFrame'
import { PAGE, PAGINATION, spriteAreas } from './cyclopediaLayout'
import type { Rect } from './cyclopediaScan'
import { scanLog } from './scanDiagnostics'
import { changed, GRID_H, GRID_W, LABEL_H, LABEL_W, NEW_PAGE, PageWatch, type Grid, type Label } from './pageWatch'

const TICK_MS = 500

/**
 * The grid cells over the page's creatures, wherever the layout draws one (`spriteAreas`): they
 * animate (a fire elemental flickers over a percent of the page), which would keep a page from
 * ever looking still, or pass for a turn. Left out of every grid, the page is its text and frames.
 */
const SPRITE_CELLS: number[] = (() => {
  const areas = spriteAreas()
  const out: number[] = []
  for (let gy = 0; gy < GRID_H; gy++)
    for (let gx = 0; gx < GRID_W; gx++) {
      // The cell's page pixels, with a pixel's margin.
      const x0 = (gx * PAGE.w) / GRID_W - 1
      const x1 = ((gx + 1) * PAGE.w) / GRID_W + 1
      const y0 = (gy * PAGE.h) / GRID_H - 1
      const y1 = ((gy + 1) * PAGE.h) / GRID_H + 1
      if (areas.some((a) => x1 > a.x && x0 < a.x + a.w && y1 > a.y && y0 < a.y + a.h)) out.push(gy * GRID_W + gx)
    }
  return out
})()
const THUMB_W = 128

/** The same window, give or take a pixel of rounding. */
const sameRect = (a: Rect, b: Rect) =>
  Math.abs(a.x0 - b.x0) <= 2 && Math.abs(a.y0 - b.y0) <= 2 && Math.abs(a.x1 - b.x1) <= 2 && Math.abs(a.y1 - b.y1) <= 2

export type LiveState = 'looking' | 'watching'
/**
 * One page: the Cyclopedia window cut from the frame, and a small picture of it to list. `picture`:
 * its file in the diagnostics record, when one is kept. `overview()`: the page read as a class
 * overview; coming back to it is then passed over (no read, no chime), as it has nothing to save.
 */
export type LivePage = { frame: HTMLCanvasElement; thumb: string; picture?: string | null; overview: () => void }

type ImageCaptureLike = { grabFrame(): Promise<ImageBitmap> }

/**
 * The stream's latest frame, drawn into one canvas reused for every frame. Two sources: ImageCapture
 * (frames keep coming while the page is hidden) and a video element. Safari's `grabFrame` hands a
 * Retina window over at half its pixels (the screen's points), blurring the text; the video element
 * may have them all. Whichever gives the larger frame is used; `sizes` tells which did what.
 */
function frameGrabber(stream: MediaStream): {
  kind: string
  grab: () => Promise<HTMLCanvasElement | null>
  sizes: () => { bitmap: string | null; video: string | null }
  stop: () => void
} {
  const track = stream.getVideoTracks()[0]!
  // Ask for every pixel the window has (a browser may otherwise scale it down).
  const { width, height } = track.getSettings()
  if (width && height) void track.applyConstraints({ width, height }).catch(() => {})
  const out = canvas(1, 1)
  const draw = (src: CanvasImageSource, w: number, h: number) => {
    if (out.width !== w || out.height !== h) {
      out.width = w
      out.height = h
    }
    ctx2d(out).drawImage(src, 0, 0)
    return out
  }
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  void video.play().catch(() => {})
  const videoReady = () => video.readyState >= 2 && video.videoWidth > 0
  let bitmapSize: string | null = null
  const sizes = () => ({ bitmap: bitmapSize, video: videoReady() ? `${video.videoWidth}x${video.videoHeight}` : null })
  const stop = () => {
    video.pause()
    video.srcObject = null
  }
  const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike }).ImageCapture
  if (IC) {
    const capture = new IC(track)
    return {
      kind: 'imageCapture',
      grab: async () => {
        const bitmap = await capture.grabFrame()
        try {
          bitmapSize = `${bitmap.width}x${bitmap.height}`
          if (videoReady() && video.videoWidth > bitmap.width) return draw(video, video.videoWidth, video.videoHeight)
          return draw(bitmap, bitmap.width, bitmap.height)
        } finally {
          bitmap.close()
        }
      },
      sizes,
      stop,
    }
  }
  return { kind: 'video', grab: async () => (videoReady() ? draw(video, video.videoWidth, video.videoHeight) : null), sizes, stop }
}

/**
 * Watch a shared window until the returned function is called (which also ends the sharing).
 * `state` says whether the Cyclopedia window was found yet; `page` gets each new page; `ended` is
 * called when the player stops sharing from the browser's own controls.
 */
export function watchWindow(
  stream: MediaStream,
  on: { state: (s: LiveState) => void; page: (p: LivePage) => void; ended: () => void },
): () => void {
  const grabber = frameGrabber(stream)
  const watch = new PageWatch()
  const small = canvas(GRID_W, GRID_H)
  const sctx = ctx2d(small)
  sctx.imageSmoothingEnabled = true
  sctx.imageSmoothingQuality = 'high'
  const labelCanvas = canvas(LABEL_W, LABEL_H)
  const lctx = ctx2d(labelCanvas)
  let rect: Rect | null = null
  /** The frame size `rect` was found in: frames of another size (the window resized, or another source) are searched again. */
  let rectIn = ''
  let busy = false
  let stopped = false
  let searches = 0
  let pages = 0
  // Looked up each time: a download starts a new record, which the rest of the session goes to.
  const log = () => scanLog()
  const round = (x: number | null) => (x == null ? null : Math.round(x * 10000) / 10000)

  const gridOf = (frame: HTMLCanvasElement, r: Rect): Grid => {
    sctx.drawImage(frame, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, 0, 0, GRID_W, GRID_H)
    const d = sctx.getImageData(0, 0, GRID_W, GRID_H).data
    // Animated creatures left out (see SPRITE_CELLS): the page is still when its text is.
    for (const i of SPRITE_CELLS) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0
    const g = new Uint8Array(GRID_W * GRID_H)
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4]! * 299 + d[i * 4 + 1]! * 587 + d[i * 4 + 2]! * 114) / 1000
    return g
  }

  /** The page number, at the layout's size whatever the window's. */
  const labelOf = (frame: HTMLCanvasElement, r: Rect): Label => {
    const s = (r.x1 - r.x0) / PAGE.w
    lctx.drawImage(frame, r.x0 + PAGINATION.x * s, r.y0 + PAGINATION.y * s, PAGINATION.w * s, PAGINATION.h * s, 0, 0, LABEL_W, LABEL_H)
    const d = lctx.getImageData(0, 0, LABEL_W, LABEL_H).data
    const l = new Uint8Array(LABEL_W * LABEL_H)
    for (let i = 0; i < l.length; i++) l[i] = Math.max(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!)
    return l
  }

  /** Overview pages seen so far; the player passes through them between classes. */
  const overviews: Grid[] = []

  const cut = (frame: HTMLCanvasElement, r: Rect, grid: Grid): LivePage => {
    const page = cutCyclopedia(frame, r)
    const thumb = canvas(THUMB_W, Math.max(1, Math.round((page.height / page.width) * THUMB_W)))
    thumb.getContext('2d')!.drawImage(page, 0, 0, thumb.width, thumb.height)
    const picture = log()?.picture('page', page)
    log()?.event('livePage', { n: ++pages, width: page.width, height: page.height, picture })
    return { frame: page, thumb: thumb.toDataURL('image/jpeg', 0.8), picture, overview: () => void overviews.push(grid) }
  }

  const tick = async () => {
    if (busy || stopped) return
    busy = true
    try {
      const t0 = performance.now()
      const frame = await grabber.grab()
      const grabMs = Math.round(performance.now() - t0)
      if (!frame || stopped) {
        log()?.event('noFrame', { grabMs })
        return
      }
      const size = `${frame.width}x${frame.height}`
      if (rect && size !== rectIn) {
        log()?.event('frameResized', { from: rectIn, to: size })
        rect = null
        watch.reset()
      }
      if (!rect) {
        const t1 = performance.now()
        rect = findCyclopedia(frame)
        rectIn = size
        searches++
        const picture = rect || searches === 1 || searches % 20 === 0 ? log()?.picture('frame', frame) : undefined
        log()?.event('search', { n: searches, grabMs, sizes: grabber.sizes(), ms: Math.round(performance.now() - t1), width: frame.width, height: frame.height, rect, picture, hidden: document.hidden })
        if (rect) on.state('watching')
        return
      }
      const grid = gridOf(frame, rect)
      const read = watch.push(grid, labelOf(frame, rect))
      log()?.event('tick', { grabMs, hidden: document.hidden, fromPrev: round(watch.last.fromPrev), fromRead: round(watch.last.fromRead), label: watch.last.label, read })
      if (!read) return
      // A settled page is checked for the window before it's read: once the player closes the
      // Cyclopedia (or moves it), the same area shows the game, which would read as a missed page.
      const there = findCyclopedia(frame)
      if (!there || !sameRect(there, rect)) {
        log()?.event('windowLost', { rect, now: there })
        rect = there
        watch.reset()
        if (!there) on.state('looking')
        return
      }
      if (overviews.some((o) => changed(o, grid) <= NEW_PAGE)) log()?.event('skipOverview', {})
      else on.page(cut(frame, rect, grid))
    } catch (e) {
      // A frame that couldn't be grabbed: try the next.
      log()?.event('grabError', { message: e instanceof Error ? e.message : String(e) })
    } finally {
      busy = false
    }
  }

  log()?.event('liveStart', { grabber: grabber.kind, settings: stream.getVideoTracks()[0]?.getSettings() })
  on.state('looking')
  const timer = window.setInterval(() => void tick(), TICK_MS)
  const track = stream.getVideoTracks()[0]
  track?.addEventListener('ended', on.ended)
  return () => {
    log()?.event('liveStop', { searches, pages })
    stopped = true
    window.clearInterval(timer)
    track?.removeEventListener('ended', on.ended)
    stream.getTracks().forEach((t) => t.stop())
    grabber.stop()
  }
}
