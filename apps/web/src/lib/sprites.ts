/**
 * Remote GIF fallbacks for outfits/mounts when our look atlases have no frames for that looktype.
 * Creatures are drawn only from `public/outfits` (see LookSprite / CreatureArt) — no library GIFs.
 */

export function outfitSprite(lookType: number | null, addons: number): string | null {
  return lookType == null
    ? null
    : `https://static.tibia.com/images/charactertrade/outfits/${lookType}_${addons & 3}.gif`
}

export function mountSprite(id: string): string {
  return `https://static.tibia.com/images/charactertrade/mounts/${id}.gif`
}
