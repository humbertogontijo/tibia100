/**
 * Fallback slug when a creature name is not in the TibiaWiki-derived catalog
 * (same compact rule as `scripts/generate-catalogs.mjs`).
 *
 * Wiki pages use parentheticals the game does not show ("Butterfly (Blue)", "Fish (Creature)").
 * Char Bazaar lists the bare in-game name, so several wiki rows can share one bazaar label.
 */
export function creatureDisplayNameToSlug(displayName: string): string {
  return displayName.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** In-game label: drop wiki-only parentheticals ("Butterfly (Blue)" → "Butterfly"). */
export function creatureDisplayName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Compact key of the in-game label (bazaar / Cyclopedia text without "(…)"). */
export function bareCreatureKey(name: string): string {
  return creatureDisplayNameToSlug(creatureDisplayName(name))
}
