/**
 * Every charm: Major or Minor, and the charm points each of its three stages costs. Frozen from
 * Tibia Draptor's list on 2026-12-08; kept by hand since. Ids come from Crystal Server (`charmCatalog`).
 */
export const CHARMS: readonly { name: string; type: 'Major' | 'Minor'; costs: readonly number[] }[] = [
  { name: 'Adrenaline Burst', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Bless', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Carnage', type: 'Major', costs: [600, 900, 3000] },
  { name: 'Cleanse', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Cripple', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Curse', type: 'Major', costs: [360, 540, 1800] },
  { name: 'Divine Wrath', type: 'Major', costs: [600, 900, 3000] },
  { name: 'Dodge', type: 'Major', costs: [240, 360, 1200] },
  { name: 'Enflame', type: 'Major', costs: [400, 600, 2000] },
  { name: 'Fatal Hold', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Freeze', type: 'Major', costs: [320, 480, 1600] },
  { name: 'Gut', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Low Blow', type: 'Major', costs: [800, 1200, 4000] },
  { name: 'Numb', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Overflux', type: 'Major', costs: [600, 900, 3000] },
  { name: 'Overpower', type: 'Major', costs: [600, 900, 3000] },
  { name: 'Parry', type: 'Major', costs: [400, 600, 2000] },
  { name: 'Poison', type: 'Major', costs: [240, 360, 1200] },
  { name: 'Savage Blow', type: 'Major', costs: [800, 1200, 4000] },
  { name: 'Scavenge', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Vampiric Embrace', type: 'Minor', costs: [100, 150, 225] },
  { name: 'Void Inversion', type: 'Minor', costs: [100, 150, 225] },
  { name: "Void's Call", type: 'Minor', costs: [100, 150, 225] },
  { name: 'Wound', type: 'Major', costs: [240, 360, 1200] },
  { name: 'Zap', type: 'Major', costs: [320, 480, 1600] },
]
