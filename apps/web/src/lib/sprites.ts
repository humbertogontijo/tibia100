/** Sprite URLs. Images are decorative: every <Sprite> falls back to a monogram on error. */

export function outfitSprite(lookType: number | null, addons: number): string | null {
  return lookType == null
    ? null
    : `https://static.tibia.com/images/charactertrade/outfits/${lookType}_${addons & 3}.gif`
}

export function mountSprite(id: string): string {
  return `https://static.tibia.com/images/charactertrade/mounts/${id}.gif`
}

/**
 * Creature/boss images, best first: the static.tibia.com image TibiaData lists for it (`img`, see
 * packages/bazaar-data/src/creature_images.ts), else Tibia's usual `library/<key>.gif`, then the
 * TibiaWiki image as a last resort.
 */
export function creatureSprites(entry: { key: string; name: string; img?: string }): string[] {
  return [
    `https://static.tibia.com/images/${entry.img ?? `library/${entry.key}.gif`}`,
    `https://tibia.fandom.com/wiki/Special:Redirect/file/${encodeURIComponent(entry.name.replace(/ /g, '_'))}.gif`,
  ]
}
