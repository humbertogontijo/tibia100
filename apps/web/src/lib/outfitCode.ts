/**
 * The Tibia client's outfit clipboard format, so a look made here pastes into the game's
 * "Customise Character" window and back. The client's "Copy (all)" / "Copy (colours)" buttons put
 * a JSON object on the clipboard as CBOR, base64-encoded without trailing `=`:
 *
 * - colours: `{ head, torso, legs, detail }` (outfit palette indices, 0–132)
 * - everything: `{ name, outfit: { id, firstAddOn, secondAddOn, color }, mount: { id, color },
 *   summon: { id } }` (ids are looktypes; 0: none)
 *
 * The client writes the keys sorted (Qt's QJsonObject order), and so does `encodeOutfitCode`.
 */

export type OutfitColors = { head: number; torso: number; legs: number; detail: number }

export type OutfitPreset = {
  name: string
  outfit: { id: number; firstAddOn: boolean; secondAddOn: boolean; color: OutfitColors }
  mount: { id: number; color: OutfitColors }
  summon: { id: number }
}

export type OutfitClip = { kind: 'colors'; colors: OutfitColors } | { kind: 'preset'; preset: OutfitPreset }

/** Palette size: 19 columns (greys, then 18 hues) × 7 rows. */
export const PALETTE_COLUMNS = 19
export const PALETTE_SIZE = 133

/** The outfit palette as RGB, index → 0xRRGGBB (the client's HSV table). */
export const OUTFIT_PALETTE: readonly number[] = [
  0xffffff, 0xffd4bf, 0xffe9bf, 0xffffbf, 0xe9ffbf, 0xd4ffbf, 0xbfffbf, 0xbfffd4, 0xbfffe9, 0xbfffff, 0xbfe9ff, 0xbfd4ff,
  0xbfbfff, 0xd4bfff, 0xe9bfff, 0xffbfff, 0xffbfe9, 0xffbfd4, 0xffbfbf, 0xdadada, 0xbf9f8f, 0xbfaf8f, 0xbfbf8f, 0xafbf8f,
  0x9fbf8f, 0x8fbf8f, 0x8fbf9f, 0x8fbfaf, 0x8fbfbf, 0x8fafbf, 0x8f9fbf, 0x8f8fbf, 0x9f8fbf, 0xaf8fbf, 0xbf8fbf, 0xbf8faf,
  0xbf8f9f, 0xbf8f8f, 0xb6b6b6, 0xbf7f5f, 0xbf9f5f, 0xbfbf5f, 0x9fbf5f, 0x7fbf5f, 0x5fbf5f, 0x5fbf7f, 0x5fbf9f, 0x5fbfbf,
  0x5f9fbf, 0x5f7fbf, 0x5f5fbf, 0x7f5fbf, 0x9f5fbf, 0xbf5fbf, 0xbf5f9f, 0xbf5f7f, 0xbf5f5f, 0x919191, 0xbf6a3f, 0xbf943f,
  0xbfbf3f, 0x94bf3f, 0x6abf3f, 0x3fbf3f, 0x3fbf6a, 0x3fbf94, 0x3fbfbf, 0x3f94bf, 0x3f6abf, 0x3f3fbf, 0x6a3fbf, 0x943fbf,
  0xbf3fbf, 0xbf3f94, 0xbf3f6a, 0xbf3f3f, 0x6d6d6d, 0xff5500, 0xffaa00, 0xffff00, 0xaaff00, 0x54ff00, 0x00ff00, 0x00ff54,
  0x00ffaa, 0x00ffff, 0x00a9ff, 0x0055ff, 0x0000ff, 0x5500ff, 0xa900ff, 0xfe00ff, 0xff00aa, 0xff0055, 0xff0000, 0x484848,
  0xbf3f00, 0xbf7f00, 0xbfbf00, 0x7fbf00, 0x3fbf00, 0x00bf00, 0x00bf3f, 0x00bf7f, 0x00bfbf, 0x007fbf, 0x003fbf, 0x0000bf,
  0x3f00bf, 0x7f00bf, 0xbf00bf, 0xbf007f, 0xbf003f, 0xbf0000, 0x242424, 0x7f2a00, 0x7f5500, 0x7f7f00, 0x557f00, 0x2a7f00,
  0x007f00, 0x007f2a, 0x007f55, 0x007f7f, 0x00547f, 0x002a7f, 0x00007f, 0x2a007f, 0x54007f, 0x7f007f, 0x7f0055, 0x7f002a,
  0x7f0000,
]

export const paletteCss = (i: number): string => `#${(OUTFIT_PALETTE[i] ?? 0xffffff).toString(16).padStart(6, '0')}`

/** Out-of-range indices become 0, as the client does on paste. */
export const fixColor = (i: unknown): number =>
  typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < PALETTE_SIZE ? i : 0

// ---- CBOR (the subset JSON maps to) -------------------------------------------------------

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

function cborHead(out: number[], major: number, n: number) {
  const m = major << 5
  if (n < 24) out.push(m | n)
  else if (n < 0x100) out.push(m | 24, n)
  else if (n < 0x10000) out.push(m | 25, n >> 8, n & 0xff)
  else if (n < 0x1_0000_0000) out.push(m | 26, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff)
  else {
    const hi = Math.floor(n / 0x1_0000_0000)
    const lo = n >>> 0
    out.push(m | 27, (hi >>> 24) & 0xff, (hi >> 16) & 0xff, (hi >> 8) & 0xff, hi & 0xff)
    out.push((lo >>> 24) & 0xff, (lo >> 16) & 0xff, (lo >> 8) & 0xff, lo & 0xff)
  }
}

function cborEncode(v: Json, out: number[]) {
  if (v === null) out.push(0xf6)
  else if (v === false) out.push(0xf4)
  else if (v === true) out.push(0xf5)
  else if (typeof v === 'number') {
    if (Number.isSafeInteger(v)) cborHead(out, v < 0 ? 1 : 0, v < 0 ? -1 - v : v)
    else {
      const b = new Uint8Array(8)
      new DataView(b.buffer).setFloat64(0, v)
      out.push(0xfb, ...b)
    }
  } else if (typeof v === 'string') {
    const b = new TextEncoder().encode(v)
    cborHead(out, 3, b.length)
    out.push(...b)
  } else if (Array.isArray(v)) {
    cborHead(out, 4, v.length)
    for (const x of v) cborEncode(x, out)
  } else {
    const keys = Object.keys(v).sort()
    cborHead(out, 5, keys.length)
    for (const k of keys) {
      cborEncode(k, out)
      cborEncode(v[k]!, out)
    }
  }
}

function cborDecode(b: Uint8Array): Json {
  let p = 0
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const need = (n: number) => {
    if (p + n > b.length) throw new Error('truncated')
  }
  const arg = (info: number): number => {
    if (info < 24) return info
    const n = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : 0
    if (!n) throw new Error('unsupported length')
    need(n)
    let v = 0
    for (let i = 0; i < n; i++) v = v * 256 + b[p++]!
    return v
  }
  const half = (h: number) => {
    const e = (h >> 10) & 0x1f
    const f = h & 0x3ff
    const s = h & 0x8000 ? -1 : 1
    return s * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15))
  }
  const item = (depth: number): Json => {
    if (depth > 32) throw new Error('too deep')
    need(1)
    const ib = b[p++]!
    const major = ib >> 5
    const info = ib & 0x1f
    switch (major) {
      case 0:
        return arg(info)
      case 1:
        return -1 - arg(info)
      case 2:
      case 3: {
        const n = arg(info)
        need(n)
        const bytes = b.subarray(p, (p += n))
        return major === 3 ? new TextDecoder().decode(bytes) : null
      }
      case 4: {
        const n = arg(info)
        const a: Json[] = []
        for (let i = 0; i < n; i++) a.push(item(depth + 1))
        return a
      }
      case 5: {
        const n = arg(info)
        const o: Record<string, Json> = {}
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1)
          o[String(k)] = item(depth + 1)
        }
        return o
      }
      case 6:
        arg(info)
        return item(depth + 1)
      default: {
        if (info === 20) return false
        if (info === 21) return true
        if (info === 22 || info === 23) return null
        if (info === 25) {
          need(2)
          const h = view.getUint16(p)
          p += 2
          return half(h)
        }
        if (info === 26) {
          need(4)
          const f = view.getFloat32(p)
          p += 4
          return f
        }
        if (info === 27) {
          need(8)
          const f = view.getFloat64(p)
          p += 8
          return f
        }
        throw new Error('unsupported simple value')
      }
    }
  }
  return item(0)
}

// ---- base64 ------------------------------------------------------------------------------

function toB64(bytes: number[]): string {
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/=+$/, '')
}

function fromB64(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')
  if (!clean || /[^A-Za-z0-9+/]/.test(clean)) throw new Error('not base64')
  const s = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

// ---- the formats -------------------------------------------------------------------------

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function readColors(v: unknown): OutfitColors | null {
  if (!isObj(v) || !isInt(v.head) || !isInt(v.torso) || !isInt(v.legs) || !isInt(v.detail)) return null
  return { head: fixColor(v.head), torso: fixColor(v.torso), legs: fixColor(v.legs), detail: fixColor(v.detail) }
}

function readPreset(v: unknown): OutfitPreset | null {
  if (!isObj(v) || typeof v.name !== 'string') return null
  const { outfit, mount, summon } = v
  if (!isObj(outfit) || !isInt(outfit.id) || typeof outfit.firstAddOn !== 'boolean') return null
  if (typeof outfit.secondAddOn !== 'boolean') return null
  const outfitColor = readColors(outfit.color)
  if (!outfitColor || !isObj(mount) || !isInt(mount.id)) return null
  const mountColor = readColors(mount.color)
  if (!mountColor || !isObj(summon) || !isInt(summon.id)) return null
  return {
    name: v.name,
    outfit: { id: outfit.id & 0xffff, firstAddOn: outfit.firstAddOn, secondAddOn: outfit.secondAddOn, color: outfitColor },
    mount: { id: mount.id & 0xffff, color: mountColor },
    summon: { id: summon.id & 0xffff },
  }
}

/** The clipboard text the game's "Copy" buttons produce for this preset or colour set. */
export function encodeOutfitCode(clip: OutfitClip): string {
  const out: number[] = []
  cborEncode(clip.kind === 'colors' ? clip.colors : (clip.preset as unknown as Json), out)
  return toB64(out)
}

/** A game outfit code (everything, or colours only), or null when the text isn't one. */
export function decodeOutfitCode(text: string): OutfitClip | null {
  let json: Json
  try {
    json = cborDecode(fromB64(text.trim()))
  } catch {
    return null
  }
  // The client tries the full preset first, then a colour set.
  const preset = readPreset(json)
  if (preset) return { kind: 'preset', preset }
  const colors = readColors(json)
  return colors ? { kind: 'colors', colors } : null
}
