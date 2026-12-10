/**
 * Event ties TibiaWiki's links miss (a monster whose location doesn't link the event, like Bane
 * Bringer's), by event name (as the wiki names it) and catalog key. Frozen from Tibia Draptor's
 * hand-kept lists on 2026-12-08; kept by hand since. See `eventCatalog`'s `extra`.
 */
export const EVENT_TIES: Record<string, { achievement?: readonly string[]; bestiary?: readonly string[] }> = {
  'A Piece of Cake': { achievement: ['94', '176'], bestiary: ['cakegolem'] },
  'Annual Autumn Vintage': { achievement: ['204'], bestiary: ['berrypest'] },
  Bewitched: { achievement: ['94', '183', '184', '185', '186', '187', '188', '486'], bestiary: ['banebringer'] },
  "Demon's Lullaby": { achievement: ['177', '178'] },
  Orcsoberfest: { achievement: ['496', '497', '499'], bestiary: ['cow', 'roastpork', 'orger', 'loricateorger', 'bellicoseorger'] },
  'Rise of Devovorga': { achievement: ['94', '96', '97', '98', '99', '100', '101', '102', '103', '104'] },
  'The Lightbearer': { bestiary: ['duskbringer', 'shadowhound', 'heraldofgloom', 'acolyteofdarkness', 'nightslayer', 'doomsdaycultist', 'midnightwarrior', 'brideofnight', 'midnightspawn', 'baneoflight'] },
  'Winterlight Solstice': { achievement: ['480', '481'], bestiary: ['animatedsnowman', 'balefulbunny', 'percht', 'schiach'] },
  Christmas: { achievement: ['112', '118'], bestiary: ['grynchclangoblin'] },
  Halloween: { achievement: ['139'] },
  'Flower Month': { achievement: ['73', '253'], bestiary: ['dryad'] },
}
