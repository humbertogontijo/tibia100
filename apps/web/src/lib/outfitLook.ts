/**
 * How a character looks: the outfit, addons and colours picked in the outfit editor (like the
 * game's "Customise Character" window), plus the mount. Ids are game looktypes, so a look
 * round-trips through the game's clipboard code (see `outfitCode.ts`) even for outfits the site
 * catalog doesn't list.
 */
import type { Catalog, OutfitEntry } from '../data/catalog'
import type { Character, Sex } from '../data/characters'
import { fixColor, type OutfitColors, type OutfitPreset } from './outfitCode'

export type CharacterLook = {
  /** Outfit looktype. */
  outfit: number
  /** Bits: 1 first addon, 2 second. */
  addons: number
  colors: OutfitColors
  /** Mount looktype; 0: none. */
  mount: number
  mountColors: OutfitColors
  /** Whether the character is shown riding the mount. */
  mounted: boolean
  /** The game's summon (familiar) looktype, kept so a pasted code copies back unchanged. */
  summon?: number
}

export const DEFAULT_COLORS: OutfitColors = { head: 78, torso: 69, legs: 58, detail: 76 }

/** The catalog outfit a looktype belongs to (either sex). */
export function outfitOfLook(catalog: Catalog, look: number): OutfitEntry | undefined {
  return catalog.outfit.find((o) => o.male === look || o.female === look)
}

/** The outfit's looktype for a sex (the other sex's when that one doesn't exist). */
export function lookFor(o: OutfitEntry, sex: Sex): number | null {
  return sex === 'female' ? (o.female ?? o.male) : (o.male ?? o.female)
}

/** A looktype moved to the character's sex, as the game does when pasting the other sex's code. */
export function lookForSex(catalog: Catalog, look: number, sex: Sex): number {
  const o = outfitOfLook(catalog, look)
  return (o && lookFor(o, sex)) ?? look
}

/** The look shown before the player picks one: their rarest owned outfit, with its addons. */
export function defaultLook(catalog: Catalog, c: Character): CharacterLook | null {
  const best = Object.entries(c.outfit)
    .map(([k, a]) => ({ o: catalog.index.outfit.get(k), a }))
    .filter((x) => x.o && x.o.holders != null)
    .sort((x, y) => x.o!.holders! - y.o!.holders!)[0]
  const look = best?.o && lookFor(best.o, c.sex)
  if (!look) return null
  return { outfit: look, addons: best.a & 3, colors: DEFAULT_COLORS, mount: 0, mountColors: DEFAULT_COLORS, mounted: false }
}

export function lookToPreset(look: CharacterLook, name = ''): OutfitPreset {
  return {
    name,
    outfit: { id: look.outfit, firstAddOn: (look.addons & 1) !== 0, secondAddOn: (look.addons & 2) !== 0, color: { ...look.colors } },
    mount: { id: look.mount, color: { ...look.mountColors } },
    summon: { id: look.summon ?? 0 },
  }
}

/**
 * A pasted preset applied over the current look, the way the game applies one: outfit 0 keeps
 * the current outfit, mount 0 unmounts but still takes the mount colours.
 */
export function presetToLook(catalog: Catalog, preset: OutfitPreset, current: CharacterLook, sex: Sex): CharacterLook {
  const next: CharacterLook = { ...current, mountColors: { ...preset.mount.color } }
  if (preset.outfit.id) {
    next.outfit = lookForSex(catalog, preset.outfit.id, sex)
    next.addons = (preset.outfit.firstAddOn ? 1 : 0) | (preset.outfit.secondAddOn ? 2 : 0)
    next.colors = { ...preset.outfit.color }
  }
  if (preset.mount.id) {
    next.mount = preset.mount.id
    next.mounted = true
  } else next.mounted = false
  if (preset.summon.id) next.summon = preset.summon.id
  else delete next.summon
  return next
}

function coerceColors(v: unknown): OutfitColors {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { head: fixColor(o.head), torso: fixColor(o.torso), legs: fixColor(o.legs), detail: fixColor(o.detail) }
}

const id16 = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 0x10000 ? v : 0)

/** A stored look, or undefined when it isn't one. */
export function coerceLook(v: unknown): CharacterLook | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const outfit = id16(o.outfit)
  if (!outfit) return undefined
  const summon = id16(o.summon)
  return {
    outfit,
    addons: typeof o.addons === 'number' ? o.addons & 3 : 0,
    colors: coerceColors(o.colors),
    mount: id16(o.mount),
    mountColors: coerceColors(o.mountColors),
    mounted: o.mounted === true && id16(o.mount) !== 0,
    ...(summon ? { summon } : {}),
  }
}
