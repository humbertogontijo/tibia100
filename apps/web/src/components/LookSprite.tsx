/**
 * How every sprite-based picture is drawn: outfits, mounts and monsters all come from the same
 * looktype atlases (see `lib/outfitRender.ts`), coloured on a canvas like the game does. Where the
 * site has no frames for a look, `fallback` is shown (default: a monogram).
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { MountEntry, OutfitEntry } from '../data/catalog'
import type { Sex } from '../data/characters'
import { DEFAULT_COLORS, lookFor, type CharacterLook } from '../lib/outfitLook'
import {
  monsterLook,
  monsterLooksNow,
  drawLook,
  idleTick,
  loadMonsterLooks,
  loadLook,
  LOOK_MIN,
  lookForMonster,
  lookSize,
  type MonsterLooks,
  type LoadedLook,
  type LookFrame,
} from '../lib/outfitRender'
import { Sprite } from './ui'

const PHASE_MS = 140

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Where the picture sits in its box, and the box's size when the look needs more than the usual
 * 2×2 tiles. The size on screen is CSS's (`.look-canvas`): the look's own pixels times a whole
 * `--look-scale`, so a look is never shrunk and a one-tile monster stays smaller than a big one.
 */
function lookStyle(size: number, shift: Shift): CSSProperties | undefined {
  if (size <= LOOK_MIN && !shift) return undefined
  return {
    ...(size > LOOK_MIN ? { '--look-size': `${size}px` } : null),
    ...(shift ? { transform: `translate(${shift.x}%, ${shift.y}%)` } : null),
  } as CSSProperties
}

/**
 * A look drawn on a canvas (coloured, with its mount when riding). `animate` walks it; standing,
 * looks with an idle animation (e.g. Battle Mage) play it, as in the game. While the frames load
 * nothing is shown; when the site has none for this looktype, `fallback` is shown (default: a
 * monogram).
 */
export function LookSprite({
  look,
  animate = false,
  still = false,
  fallback,
  alt,
}: {
  look: CharacterLook
  animate?: boolean
  /** Standing, without the idle animation, drawn once per look and shown as a shared image (for
   * pages that show hundreds of looks: a canvas each is slow to create). */
  still?: boolean
  fallback?: string | string[] | null
  alt: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  // The frames are kept with the look they were loaded for: when a reused sprite gets another look
  // (a map marker regrouped on zoom, a sorted list), the old look's frames are never drawn as the new
  // one, nor cached under its name (a spider drawn and kept as a bear).
  const loadKey = `${look.outfit}|${look.mount}|${look.mounted ? 1 : 0}`
  const [frames, setFrames] = useState<{ key: string; loaded: LoadedLook } | null>(null)
  const loaded = frames?.key === loadKey ? frames.loaded : null
  const [frame, setFrame] = useState<LookFrame>({ idleAt: 0 })
  const ok = loaded?.outfit != null
  const idleMs = loaded && !animate && !still && !reducedMotion() ? idleTick(loaded, look.mounted) : null

  useEffect(() => {
    let live = true
    loadLook(look).then((l) => live && setFrames({ key: loadKey, loaded: l }))
    return () => {
      live = false
    }
  }, [loadKey]) // eslint-disable-line react-hooks/exhaustive-deps -- `loadKey` stands for the parts of `look` that `loadLook` reads

  useEffect(() => {
    if (animate) {
      setFrame({ walk: 0 })
      const id = setInterval(() => setFrame((f) => ({ walk: 'walk' in f ? f.walk + 1 : 0 })), PHASE_MS)
      return () => clearInterval(id)
    }
    setFrame({ idleAt: 0 })
    if (idleMs == null) return
    const start = performance.now()
    const id = setInterval(() => setFrame({ idleAt: performance.now() - start }), idleMs)
    return () => clearInterval(id)
  }, [animate, idleMs])

  // Sprites sit in the bottom-right of their box (the game draws them from that corner), so the
  // figure is centred by where its pixels are, measured once per look (colours don't move pixels)
  // so it doesn't jitter, and shared so a page of the same monster reads its pixels once.
  const shapeKey = `${look.outfit}|${look.addons}|${look.mounted ? look.mount : 0}`
  // Read from the shared maps on every render (never held in state, which would outlive the look);
  // `rendered` re-renders once this sprite has measured or drawn its look.
  const [, rendered] = useState(0)
  const shift = shifts.get(shapeKey) ?? null
  useEffect(() => {
    const canvas = ref.current
    if (still || !canvas || !loaded || !drawLook(canvas, look, loaded, frame)) return
    if (!shifts.has(shapeKey)) shifts.set(shapeKey, centreShift(canvas))
    // Sprites of one shape mount together, and the first to measure sets the shift for all of them.
    // Any that rendered before that (still unshifted, in the bottom-right corner) must render again.
    if ((shifts.get(shapeKey) ?? null) !== shift) rendered((n) => n + 1)
  }, [look, loaded, frame, shift]) // eslint-disable-line react-hooks/exhaustive-deps -- `shapeKey` follows from `look`; `still` is fixed per use

  const picKey = still ? `${shapeKey}|${colorKey(look.colors)}|${look.mounted ? colorKey(look.mountColors) : ''}` : ''
  const pic = still ? (pictures.get(picKey) ?? null) : null
  useEffect(() => {
    if (!still || !loaded?.outfit) return
    if (!pictures.has(picKey)) {
      const canvas = document.createElement('canvas')
      drawLook(canvas, look, loaded)
      pictures.set(picKey, { src: canvas.toDataURL(), size: canvas.width, shift: centreShift(canvas) })
    }
    // As above: a sprite that rendered before its shape's picture was made has none yet, so render again.
    if (!pic) rendered((n) => n + 1)
  }, [picKey, loaded, pic]) // eslint-disable-line react-hooks/exhaustive-deps -- `picKey` stands for `look` and `still`

  if (still) {
    if (pic)
      return (
        <img
          src={pic.src}
          width={pic.size}
          height={pic.size}
          alt={alt}
          className="look-canvas"
          draggable={false}
          style={lookStyle(pic.size, pic.shift)}
        />
      )
    return loaded && !ok ? <Sprite src={fallback ?? null} alt={alt} /> : null
  }

  return (
    <>
      <canvas
        ref={ref}
        role="img"
        aria-label={alt}
        hidden={!ok}
        className="look-canvas"
        width={LOOK_MIN}
        height={LOOK_MIN}
        style={lookStyle(loaded ? lookSize(loaded) : LOOK_MIN, shift)}
      />
      {loaded && !ok && <Sprite src={fallback ?? null} alt={alt} />}
    </>
  )
}

type Shift = { x: number; y: number } | null
const shifts = new Map<string, Shift>()
/** Still looks, drawn once each. */
type Picture = { src: string; size: number; shift: Shift }
const pictures = new Map<string, Picture>()
const colorKey = (c: CharacterLook['colors']) => `${c.head},${c.torso},${c.legs},${c.detail}`

/**
 * How far to move a drawn canvas (as % of its size) so its visible pixels sit in the middle.
 * Null when it can't be read or is empty.
 */
function centreShift(canvas: HTMLCanvasElement): Shift {
  const { width: w, height: h } = canvas
  let data: Uint8ClampedArray
  try {
    data = canvas.getContext('2d')!.getImageData(0, 0, w, h).data
  } catch {
    return null
  }
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  const pct = (lo: number, hi: number, n: number) => Math.round(((n / 2 - (lo + hi + 1) / 2) / n) * 1000) / 10
  return { x: pct(x0, x1, w), y: pct(y0, y1, h) }
}

/** An outfit as the catalog shows it: the sex's looktype, the given addons, the default colours. */
export function OutfitArt({ outfit, sex = 'male', addons = 0, still }: { outfit: OutfitEntry; sex?: Sex; addons?: number; still?: boolean }) {
  const id = lookFor(outfit, sex)
  if (id == null) return <Sprite src={null} alt={outfit.name} />
  return (
    <LookSprite
      look={{ outfit: id, addons: addons & 3, colors: DEFAULT_COLORS, mount: 0, mountColors: DEFAULT_COLORS, mounted: false }}
      still={still}
      alt={outfit.name}
    />
  )
}

/** A mount on its own, in the default colours. */
export function MountArt({ mount, still }: { mount: MountEntry; still?: boolean }) {
  const id = Number(mount.ids[0] ?? mount.key)
  // Mounts the wiki doesn't document yet have no look type.
  if (!Number.isFinite(id)) return <Sprite src={null} alt={mount.name} />
  return (
    <LookSprite
      look={{ outfit: id, addons: 0, colors: DEFAULT_COLORS, mount: 0, mountColors: DEFAULT_COLORS, mounted: false }}
      still={still}
      alt={mount.name}
    />
  )
}

function useMonsterLooks(): MonsterLooks | null {
  const [looks, setLooks] = useState(monsterLooksNow)
  useEffect(() => {
    if (looks) return
    let live = true
    loadMonsterLooks().then((l) => live && setLooks(l))
    return () => {
      live = false
    }
  }, [looks])
  return looks
}

/** A bestiary monster or boss from our look atlases; a monogram when we have no frames for it. */
export function MonsterArt({
  metric,
  entry,
  still,
}: {
  metric: 'bestiary' | 'bosstiary'
  entry: { key: string; name: string; wiki?: string; race?: number }
  still?: boolean
}) {
  const looks = useMonsterLooks()
  if (!looks) return <Sprite src={null} alt={entry.name} />
  const v = lookForMonster(looks, metric, entry)
  if (!v) return <Sprite src={null} alt={entry.name} />
  return <LookSprite look={monsterLook(v)} still={still} fallback={null} alt={entry.name} />
}
