/**
 * How every sprite-based picture is drawn: outfits, mounts and creatures all come from the same
 * looktype atlases (see `lib/outfitRender.ts`), coloured on a canvas like the game does. Where the
 * site has no frames for a look, `fallback` is shown (creatures use a monogram; outfits/mounts may
 * still try a tibia.com charactertrade GIF).
 */
import { useEffect, useRef, useState } from 'react'
import type { MountEntry, OutfitEntry } from '../data/catalog'
import type { Sex } from '../data/characters'
import { DEFAULT_COLORS, lookFor, type CharacterLook } from '../lib/outfitLook'
import {
  creatureLook,
  creatureLooksNow,
  drawLook,
  idleTick,
  loadCreatureLooks,
  loadLook,
  lookForCreature,
  type CreatureLooks,
  type LoadedLook,
  type LookFrame,
} from '../lib/outfitRender'
import { mountSprite, outfitSprite } from '../lib/sprites'
import { Sprite } from './ui'

const PHASE_MS = 140

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * A look drawn on a canvas (coloured, with its mount when riding). `animate` walks it; standing,
 * looks with an idle animation (e.g. Battle Mage) play it, as in the game. While the frames load
 * nothing is shown; when the site has none for this looktype, `fallback` is shown (pass `null` for
 * a monogram; omit it to try the tibia.com outfit GIF).
 */
export function LookSprite({
  look,
  animate = false,
  fallback,
  alt,
}: {
  look: CharacterLook
  animate?: boolean
  fallback?: string | string[] | null
  alt: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState<LoadedLook | null>(null)
  const [frame, setFrame] = useState<LookFrame>({ idleAt: 0 })
  const ok = loaded?.outfit != null
  const idleMs = loaded && !animate && !reducedMotion() ? idleTick(loaded, look.mounted) : null

  useEffect(() => {
    let live = true
    setLoaded(null)
    loadLook(look).then((l) => live && setLoaded(l))
    return () => {
      live = false
    }
  }, [look.outfit, look.mount, look.mounted]) // eslint-disable-line react-hooks/exhaustive-deps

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
  // figure is centred by where its pixels are, measured once per look so it doesn't jitter.
  const [shift, setShift] = useState<{ x: number; y: number } | null>(null)
  const measured = useRef<LoadedLook | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !loaded || !drawLook(canvas, look, loaded, frame)) return
    if (measured.current === loaded) return
    measured.current = loaded
    setShift(centreShift(canvas))
  }, [look, loaded, frame])

  return (
    <>
      <canvas
        ref={ref}
        role="img"
        aria-label={alt}
        hidden={!ok}
        className="look-canvas"
        style={shift ? { transform: `translate(${shift.x}%, ${shift.y}%)` } : undefined}
      />
      {loaded && !ok && (
        <Sprite
          src={fallback !== undefined ? fallback : outfitSprite(look.outfit, look.addons)}
          alt={alt}
        />
      )}
    </>
  )
}

/**
 * How far to move a drawn canvas (as % of its size) so its visible pixels sit in the middle.
 * Null when it can't be read or is empty.
 */
function centreShift(canvas: HTMLCanvasElement): { x: number; y: number } | null {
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
export function OutfitArt({ outfit, sex = 'male', addons = 0 }: { outfit: OutfitEntry; sex?: Sex; addons?: number }) {
  const id = lookFor(outfit, sex)
  if (id == null) return <Sprite src={null} alt={outfit.name} />
  return (
    <LookSprite
      look={{ outfit: id, addons: addons & 3, colors: DEFAULT_COLORS, mount: 0, mountColors: DEFAULT_COLORS, mounted: false }}
      fallback={outfitSprite(id, addons)}
      alt={outfit.name}
    />
  )
}

/** A mount on its own, in the default colours. */
export function MountArt({ mount }: { mount: MountEntry }) {
  const id = Number(mount.ids[0] ?? mount.key)
  // Mounts the wiki doesn't document yet have no look type.
  if (!Number.isFinite(id)) return <Sprite src={null} alt={mount.name} />
  return (
    <LookSprite
      look={{ outfit: id, addons: 0, colors: DEFAULT_COLORS, mount: 0, mountColors: DEFAULT_COLORS, mounted: false }}
      fallback={mountSprite(mount.ids[0] ?? mount.key)}
      alt={mount.name}
    />
  )
}

function useCreatureLooks(): CreatureLooks | null {
  const [looks, setLooks] = useState(creatureLooksNow)
  useEffect(() => {
    if (looks) return
    let live = true
    loadCreatureLooks().then((l) => live && setLooks(l))
    return () => {
      live = false
    }
  }, [looks])
  return looks
}

/** A bestiary creature or boss from our look atlases; a monogram when we have no frames for it. */
export function CreatureArt({
  metric,
  entry,
}: {
  metric: 'bestiary' | 'bosstiary'
  entry: { key: string; name: string; wiki?: string; race?: number }
}) {
  const looks = useCreatureLooks()
  if (!looks) return <Sprite src={null} alt={entry.name} />
  const v = lookForCreature(looks, metric, entry)
  if (!v) return <Sprite src={null} alt={entry.name} />
  return <LookSprite look={creatureLook(v)} fallback={null} alt={entry.name} />
}
