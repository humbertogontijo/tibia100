/** Sprite URLs. Images are decorative: every <Sprite> falls back to a monogram on error. */

export function outfitSprite(lookType: number | null, addons: number): string | null {
  return lookType == null
    ? null
    : `https://static.tibia.com/images/charactertrade/outfits/${lookType}_${addons & 3}.gif`
}

export function mountSprite(id: string): string {
  return `https://static.tibia.com/images/charactertrade/mounts/${id}.gif`
}

/** TibiaWiki creature image by page name. */
export function creatureSprite(name: string): string {
  return `https://tibia.fandom.com/wiki/Special:Redirect/file/${encodeURIComponent(name.replace(/ /g, '_'))}.gif`
}
