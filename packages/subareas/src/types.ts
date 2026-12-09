/**
 * What a subarea's grown shape rests on, strongest first:
 * - `mask`: CipSoft's own floor-7 mask (exact there; other floors grown from it).
 * - `official`: map.dat points only (its label, its NPCs).
 * - `wiki`: TibiaWiki pins only.
 */
export type Basis = 'mask' | 'official' | 'wiki'

export type GrownSubarea = {
  basis: Basis
  /** Walkable tiles, every floor. */
  tiles: number
  /** Walkable tiles by floor. */
  floors: Record<number, number>
  /** Crystal Server spawns standing in it, by creature name, most first. */
  creatures: Record<string, number>
}

export type SubareasFile = {
  source: { map: string; floors: string; wiki: string; spawns: string }
  /** By subarea id; subareas nothing places are absent. */
  subareas: Record<number, GrownSubarea>
  /** Subarea id per spawn square (`"x,y,z"`, top-left of a `cell`-sized square), from the grown
   * per-floor labels (majority subarea among spawns in that square; 0 omitted). */
  squares?: Record<string, number>
}
