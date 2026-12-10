/**
 * Where to go for each boss, for the map: TibiaWiki's pins (`@tibia100/tibia-wiki`'s
 * `boss-positions`), else Crystal Server's datapack (`@tibia100/crystal-server`'s `bosses`).
 *
 * A pin means one thing: where you go to fight the boss. One source answers, the first of:
 *
 * 1. The wiki's own spot for the boss (its infobox or page): written by players who went there,
 *    usually the way in (a teleport, a lever, the room's door).
 * 2. Crystal's lever: the way into the boss's room.
 * 3. Crystal's world spawns and raid spots, where the boss shows up in the open world. Crystal is a
 *    community rebuild with mistakes, so each must be near the place the wiki names, when it names one.
 * 4. Crystal's boss room (a lever's room, a scripted spawn), when nothing says how to get there.
 *
 * Left out: the place the wiki links to (a whole town or quest area, a median 96 tiles off the
 * boss), and Crystal's weak matches (the boss's name near some position in a script).
 */
import type { BossPin } from '@tibia100/shared/siteData'

type CrystalKind = 'spawn' | 'raid' | 'lever' | 'room' | 'script' | 'nearby'
type WikiKind = 'location' | 'page' | 'place'
export type CrystalPoint = [number, number, number, CrystalKind, ...unknown[]]
export type WikiPoint = [number, number, number, WikiKind, ...unknown[]]

/** How far (tiles, any floor) a Crystal spawn or raid may be from the place the wiki names. */
export const NEAR_PLACE = 300

const TIERS: CrystalKind[][] = [['lever'], ['spawn', 'raid'], ['room', 'script']]
const CHECKED: ReadonlySet<CrystalKind> = new Set(['spawn', 'raid'])

const far = (a: readonly unknown[], b: readonly unknown[]) => Math.max(Math.abs((a[0] as number) - (b[0] as number)), Math.abs((a[1] as number) - (b[1] as number)))
const pin = (p: readonly unknown[]): BossPin => [p[0] as number, p[1] as number, p[2] as number]

export type BossPinsResult = { pins: BossPin[]; dropped: CrystalPoint[] }

export function bossPins(crystal: CrystalPoint[], wiki: WikiPoint[]): BossPinsResult {
  const spots = wiki.filter((p) => p[3] !== 'place')
  if (spots.length) return { pins: spots.map(pin), dropped: [] }
  const places = wiki.filter((p) => p[3] === 'place')
  const dropped: CrystalPoint[] = []
  const trusted = crystal.filter((p) => {
    const bad = CHECKED.has(p[3]) && places.length > 0 && !places.some((w) => far(p, w) <= NEAR_PLACE)
    if (bad) dropped.push(p)
    return !bad
  })
  for (const tier of TIERS) {
    const pins = trusted.filter((p) => tier.includes(p[3])).map(pin)
    if (pins.length) return { pins, dropped }
  }
  return { pins: [], dropped }
}
