/**
 * Draws a coloured outfit (and its mount) from the atlases `scripts/outfit-sprites.py` packs into
 * `public/outfits`. Colouring works like the game's: the template frame marks each pixel's part
 * (yellow head, red torso, green legs, blue detail) and that pixel is multiplied by the part's
 * palette colour.
 */
import { assetUrl } from './paths'
import { OUTFIT_PALETTE, type OutfitColors } from './outfitCode'
import type { CharacterLook } from './outfitLook'

/**
 * looktype → [walk phases, frame size, "o" outfit | "m" mount, idle phases, idle phase ms]. The
 * idle frames follow the walk frames in the atlas: one standing frame, or several for looks that
 * animate while standing (e.g. Battle Mage). Without them, a look stands on its first walk phase.
 */
type AtlasIndex = Record<string, [number, number, 'o' | 'm', number?, number?]>

let indexPromise: Promise<AtlasIndex> | null = null
const atlases = new Map<number, Promise<HTMLImageElement | null>>()

export function loadAtlasIndex(): Promise<AtlasIndex> {
  // Revalidated (ETag) on each load, like the catalog: the atlas URLs below are versioned by it.
  indexPromise ??= fetch(assetUrl('outfits/index.json'), { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<AtlasIndex>) : {}))
    .catch(() => {
      indexPromise = null
      return {}
    })
  return indexPromise
}

/** `meta` (the look's index row) versions the URL, so a cached atlas never meets a newer layout. */
function loadAtlas(look: number, meta: AtlasIndex[string]): Promise<HTMLImageElement | null> {
  let p = atlases.get(look)
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => {
        atlases.delete(look)
        resolve(null)
      }
      img.src = assetUrl(`outfits/${look}.png?v=${meta.join('.')}`)
    })
    atlases.set(look, p)
  }
  return p
}

type LoadedPart = { img: HTMLImageElement; frames: number; size: number; idle: number; idleMs: number }

export type LoadedLook = {
  outfit: LoadedPart | null
  mount: LoadedPart | null
}

/** The shortest idle phase of a loaded look, or null when nothing in it animates while standing. */
export function idleTick(loaded: LoadedLook, riding: boolean): number | null {
  const parts = [loaded.outfit, riding ? loaded.mount : null].filter((p): p is LoadedPart => p != null && p.idle > 1)
  return parts.length ? Math.min(...parts.map((p) => p.idleMs)) : null
}

/** Loads the atlases a look needs; parts without frames come back null. */
export async function loadLook(look: Pick<CharacterLook, 'outfit' | 'mount' | 'mounted'>): Promise<LoadedLook> {
  const index = await loadAtlasIndex()
  const part = async (id: number) => {
    const meta = id ? index[id] : undefined
    if (!meta) return null
    const img = await loadAtlas(id, meta)
    return img ? { img, frames: meta[0], size: meta[1], idle: meta[3] ?? 0, idleMs: meta[4] ?? 100 } : null
  }
  const [outfit, mount] = await Promise.all([part(look.outfit), look.mounted ? part(look.mount) : null])
  return { outfit, mount }
}


function colorize(base: ImageData, template: ImageData, colors: OutfitColors) {
  const d = base.data
  const t = template.data
  const mul = (i: number, c: number) => {
    const rgb = OUTFIT_PALETTE[c] ?? 0xffffff
    d[i] = Math.floor((d[i]! * ((rgb >> 16) & 0xff)) / 255)
    d[i + 1] = Math.floor((d[i + 1]! * ((rgb >> 8) & 0xff)) / 255)
    d[i + 2] = Math.floor((d[i + 2]! * (rgb & 0xff)) / 255)
  }
  for (let i = 0; i < t.length; i += 4) {
    if (!t[i + 3]) continue
    const r = t[i]!
    const g = t[i + 1]!
    const b = t[i + 2]!
    if (r && g && !b) mul(i, colors.head)
    else if (r && !g && !b) mul(i, colors.torso)
    else if (!r && g && !b) mul(i, colors.legs)
    else if (!r && !g && b) mul(i, colors.detail)
  }
}

function scratch(size: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return c.getContext('2d', { willReadFrequently: true })!
}

// Colourised frames, so an animating look only recolours each frame once.
const frameCache = new Map<string, HTMLCanvasElement>()
const FRAME_CACHE_MAX = 400

/** One colourised frame: the base layer plus the addon layers, then the template applied. */
function drawPart(
  img: HTMLImageElement,
  size: number,
  phase: number,
  rows: number[],
  colors: OutfitColors,
): HTMLCanvasElement {
  const key = `${img.src}|${phase}|${rows.join(',')}|${colors.head},${colors.torso},${colors.legs},${colors.detail}`
  const hit = frameCache.get(key)
  if (hit) return hit
  const canvas = paintPart(img, size, phase, rows, colors)
  if (frameCache.size >= FRAME_CACHE_MAX) frameCache.delete(frameCache.keys().next().value!)
  frameCache.set(key, canvas)
  return canvas
}

function paintPart(
  img: HTMLImageElement,
  size: number,
  phase: number,
  rows: number[],
  colors: OutfitColors,
): HTMLCanvasElement {
  const base = scratch(size)
  const tpl = scratch(size)
  for (const row of rows) {
    base.drawImage(img, phase * size, row * 2 * size, size, size, 0, 0, size, size)
    tpl.drawImage(img, phase * size, (row * 2 + 1) * size, size, size, 0, 0, size, size)
  }
  const data = base.getImageData(0, 0, size, size)
  colorize(data, tpl.getImageData(0, 0, size, size), colors)
  base.putImageData(data, 0, 0)
  return base.canvas
}

/** Which atlas column to draw: a walk phase, or the standing frame at `ms` into the idle animation. */
export type LookFrame = { walk: number } | { idleAt: number }

function column(part: LoadedPart, frame: LookFrame): number {
  if ('walk' in frame) return frame.walk % part.frames
  return part.idle > 0 ? part.frames + (Math.floor(frame.idleAt / part.idleMs) % part.idle) : 0
}

/**
 * Draws one frame of the look onto `canvas`, resized to the look's grid (see `lookSize`): a walk phase, or standing
 * (animated for looks with an idle animation). Returns false when there is nothing to draw.
 */
/** Game tiles are 32px; a look is drawn on a grid of at least 2×2 of them, at its own pixels. */
export const LOOK_TILE = 32
export const LOOK_MIN = 2 * LOOK_TILE

/** The side of the square a loaded look is drawn on: whole tiles, never under `LOOK_MIN`. */
export function lookSize(loaded: LoadedLook): number {
  const size = Math.max(LOOK_MIN, loaded.outfit?.size ?? 0, loaded.mount?.size ?? 0)
  return Math.ceil(size / LOOK_TILE) * LOOK_TILE
}

export function drawLook(
  canvas: HTMLCanvasElement,
  look: CharacterLook,
  loaded: LoadedLook,
  frame: LookFrame = { idleAt: 0 },
): boolean {
  const { outfit, mount } = loaded
  if (!outfit) return false
  const riding = look.mounted && mount != null
  const size = lookSize(loaded)
  if (canvas.width !== size) canvas.width = canvas.height = size
  // Small and read back once to centre it (see LookSprite), which is slow from a GPU canvas.
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.clearRect(0, 0, size, size)
  // Atlas rows: mount state (unmounted, mounted) × addon layer (base, first, second).
  const first = riding ? 3 : 0
  const rows = [first, ...(look.addons & 1 ? [first + 1] : []), ...(look.addons & 2 ? [first + 2] : [])]
  if (riding) {
    const m = drawPart(mount.img, mount.size, column(mount, frame), [0], look.mountColors)
    ctx.drawImage(m, size - mount.size, size - mount.size)
  }
  const o = drawPart(outfit.img, outfit.size, column(outfit, frame), rows, look.colors)
  ctx.drawImage(o, size - outfit.size, size - outfit.size)
  return true
}

// ---- creatures ---------------------------------------------------------------------------

/** Monster look vectors from `outfit-sprites.py`: keyed by catalog entry and by race id. */
export type CreatureLooks = Partial<
  Record<'bestiary' | 'bosstiary' | 'race', Record<string, number[]>>
>

/** Resolve a creature's look: catalog key first, then its race id (shared across metrics). */
export function lookForCreature(
  looks: CreatureLooks,
  metric: 'bestiary' | 'bosstiary',
  entry: { key: string; race?: number },
): number[] | undefined {
  return (
    looks[metric]?.[entry.key] ??
    (entry.race != null ? looks.race?.[String(entry.race)] : undefined) ??
    looks[metric === 'bestiary' ? 'bosstiary' : 'bestiary']?.[entry.key]
  )
}

let creaturesPromise: Promise<CreatureLooks> | null = null
let creaturesLoaded: CreatureLooks | null = null

export function loadCreatureLooks(): Promise<CreatureLooks> {
  creaturesPromise ??= fetch(assetUrl('outfits/creatures.json'), { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<CreatureLooks>) : {}))
    .catch(() => {
      creaturesPromise = null
      return {}
    })
    .then((c) => (creaturesLoaded = c))
  return creaturesPromise
}

/** The creature looks when already loaded (so a row can draw without waiting a render). */
export function creatureLooksNow(): CreatureLooks | null {
  return creaturesLoaded
}

/** A creature's look as the outfit renderer takes it. */
export function creatureLook(v: number[]): CharacterLook {
  const [outfit = 0, head = 0, torso = 0, legs = 0, detail = 0, addons = 0] = v
  const colors = { head, torso, legs, detail }
  return { outfit, addons: addons & 3, colors, mount: 0, mountColors: colors, mounted: false }
}
