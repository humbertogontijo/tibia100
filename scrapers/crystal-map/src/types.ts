export const KINDS = ['floor', 'ladder', 'teleport', 'script', 'travel'] as const
export type Kind = (typeof KINDS)[number]

/**
 * `links.json`: ways to move around Crystal Server's map. `links` is flat 7-tuples
 * `x, y, z, toX, toY, toZ, kind` (`kind` indexes `kinds`); `doors` flat `x, y, z` triples.
 */
export type LinksFile = { source: string; kinds: Kind[]; links: number[]; doors: number[] }
