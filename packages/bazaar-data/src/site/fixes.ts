/**
 * Hand-checked corrections and additions to what TibiaWiki says, each verified against the bazaar
 * (see the notes on each). Add to them only the same way.
 */

/**
 * Outfit/achievement pairs the wiki's outfit pages don't express (checked against the bazaar:
 * sellers with Yalahari of Wisdom have Yalaharian addon 1, Power addon 2; Ritualist sellers have
 * the full Summoner on male characters and the full Mage on female ones, Alumni the reverse).
 */
export const EXTRA_OUTFIT_UNLOCKS: Record<string, { ach: string; addons: number; sex?: 'male' | 'female' }[]> = {
  Yalaharian: [
    { ach: 'Yalahari of Wisdom', addons: 1 },
    { ach: 'Yalahari of Power', addons: 2 },
  ],
  Mage: [
    { ach: 'Alumni', addons: 3, sex: 'male' },
    { ach: 'Ritualist', addons: 3, sex: 'female' },
  ],
  Summoner: [
    { ach: 'Ritualist', addons: 3, sex: 'male' },
    { ach: 'Alumni', addons: 3, sex: 'female' },
  ],
}

/**
 * Ids the wiki has wrong or lacks, checked against tibia.com's bazaar (the item's name on an auction
 * page, its image, and which ids auctions actually use; the wiki ids never appear):
 * - Reliable Ram: mount 1934 on ~20k auctions (the wiki's 1936 has no image).
 * - Landsailer: mount 1938 (the wiki has no id).
 * - Dragon Slayer: looks 1688/1689 (the wiki's 1288/1289; same sprite).
 * - Lion of War: looks 1652/1653 (the wiki's 1206/1207).
 */
export const MOUNT_ID_FIXES: Record<string, string[]> = { 'Reliable Ram': ['1934'], Landsailer: ['1938'] }

/**
 * Mount → the achievement that proves it, where the wiki's mount page doesn't name one. Checked the
 * same way against the bazaar: every seller with the achievement has the mount.
 * - Landsailer: "Sail Away!" (its spoiler: "Obtaining [[Landsailer]] mount"). 8 of 8 sellers.
 */
export const MOUNT_ACHIEVEMENT_FIXES: Record<string, string> = { Landsailer: 'Sail Away!' }

/** Outfit looks the wiki has wrong (see `MOUNT_ID_FIXES`). */
export const OUTFIT_LOOK_FIXES: Record<string, { male: number; female: number }> = {
  'Dragon Slayer': { male: 1688, female: 1689 },
  'Lion of War': { male: 1652, female: 1653 },
}

/**
 * Store items auctions use under ids the wiki doesn't list (named on tibia.com auction pages). Not
 * tracked either way; listed so `unmatched` in the build output only shows ids nobody has looked at.
 */
export const KNOWN_STORE_LOOKS = new Set([1640, 1641, 1642, 1643]) // Veteran Paladin, Void Master
export const KNOWN_STORE_MOUNTS = new Set(['1645', '1946']) // Cerberus Champion, Night Hound

/** Outfits where only one of the two addons can be had (the bazaar: thousands of sellers with each
 * Yalaharian addon, none with both). */
export const ONE_ADDON_ONLY = new Set(['Yalaharian'])

/** Outfits whose second addon can only be had once the first is (an achievement for the second
 * proves both). Hand-checked on TibiaWiki; add to it only the same way:
 * - Discoverer (Measuring Tibia Quest/Spoiler): outfit at 10 explored areas, addons at 15 and 20.
 * - Insectoid (Insectoid Outfits Quest/Spoiler): outfit at 300 War Exp, addons at 500 and 1000;
 *   War Exp isn't spent, and the remains hand out every part you qualify for. */
export const SECOND_ADDON_NEEDS_FIRST = new Set(['Discoverer', 'Insectoid'])

/**
 * Achievement → the quest line it proves finished. Every entry is a chain TibiaWiki states, and the
 * bazaar has no exception (every seller with the achievement has the line finished). The chains:
 * - the quest awards the achievement at its end (its reward lists it);
 * - the achievement means a full outfit, and the wiki's outfit page says the outfit comes from
 *   the quest (`outfit: see [[X Quest]]`): no outfit without the quest, no addons without the outfit;
 * - the achievement means a mount the wiki says is tamed after completing the quest.
 * Found by checking every such chain in the wiki (quests, outfits and mounts with `expand=true`)
 * against the bazaar. Add to it only the same way.
 * - Illuminator: the Illuminator Outfits Quest ("aka Between the Lines Quest") rewards the outfit
 *   with both addons and this achievement. 3,234 of 3,234 sellers.
 * - King's Council: The Order of the Stag Quest's reward lists it. 813 of 813.
 * - You Got Horse Power (Phantasmal Jade): tamed "after completing the Soul War Quest". 1,823 of 1,823.
 * - The Rule of Raccool: full Draccoon Herald, an outfit from the 20 Years a Cook Quest. 511 of 511.
 * - The Rootwalker: full Rootwalker, an outfit from the Podzilla Quest. 13 of 13.
 * - Enlightened, Indeed: full Illuminated Warrior, an outfit from the Make Believe Quest. 6 of 6.
 * Left out:
 * - Chains the bazaar contradicts, even by a few sellers: its quest lines are the quest log's
 *   "completed" flag, which characters can lack after doing the content. Examples:
 *   - Power of Words: 3 of 17,454 sellers without the line.
 *   - A reliable Friend: 1 of 20,223.
 *   - Unleash the Beast (full Revenant, from Soul War): 306 of 1,142.
 * - Achievements a quest awards before its end. Soul Mender is for the Goshnar bosses before the last one.
 */
export const QUEST_PROOFS: [achievement: string, questLine: string][] = [
  ['Illuminator', 'Between the Lines'],
  ["King's Council", 'The Order of the Stag'],
  ['You Got Horse Power', 'Soul War'],
  ['The Rule of Raccool', '20 Years a Cook'],
  ['The Rootwalker', 'Podzilla'],
  ['Enlightened, Indeed', 'Make Believe'],
]

/**
 * Achievement points TibiaWiki has wrong. Checked against tibia.com: with these, the sum of an
 * auction's achievements matches the "Achievement Points" its page shows on all 1,401 auctions
 * that kept it (without them, 143 came out 1 to 4 short).
 * - Six Steps Ahead: 2, not 1 (124 auctions).
 * - Workhorse: 5, not 3 (38 auctions).
 * - Radiant Nimbus: 2, not 1 (1 auction).
 */
export const ACHIEVEMENT_POINT_FIXES: Record<string, number> = { 'Six Steps Ahead': 2, Workhorse: 5, 'Radiant Nimbus': 2 }

/** Outfits every character starts with (the bazaar lists them on every auction). */
export const DEFAULT_OUTFIT_TYPES = new Set(['Basic', 'Premium'])
