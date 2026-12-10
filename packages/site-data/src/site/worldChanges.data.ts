/**
 * Tibia's 15 world changes (the big ones, TibiaWiki's "World Changes" category) and what each one
 * offers, written by hand from each page's infobox and its /Spoiler page, checked 2026-12-10.
 *
 * Same rules as the mini ones (`miniWorldChanges.data.ts`). What counts as an offer, and nothing else:
 * - a reward the wiki names (achievements, a mount to tame, an outfit, a quest),
 * - a boss that only shows up in one of the change's stages,
 * - a creature that only lives where the change happens and only in one of its stages.
 *
 * Nobody reports their state (Observer only has the mini ones), so each names the keyword a Guide
 * NPC answers about it. Creatures are named by their wiki page, everything else by its catalog
 * name; the site build fails when a name doesn't resolve.
 */
import type { ChangeOffers } from './miniWorldChanges.ts'

export type WorldChangeSource = ChangeOffers & {
  /** The wiki's name for it, less "World Change" ("Awash"). */
  name: string
  wiki: string
  location: string
  /** What to ask a Guide NPC about to hear its state; absent when they don't know it. */
  keyword?: string
}

export const WORLD_CHANGES: WorldChangeSource[] = [
  {
    name: 'Awash',
    wiki: 'Awash World Change',
    location: 'Kazordoon',
    keyword: 'Awash',
    // Groam is in the Sunken Mines while they're drained. The Deepling Scouts there live in
    // Fiehonja too.
    achievement: ['Eye of the Deep'],
    bosstiary: ['Groam'],
  },
  {
    name: 'Deeplings',
    wiki: 'Deeplings World Change',
    location: 'Fiehonja',
    keyword: 'Deepling',
    // Stage 3 opens the Deepling bosses; the Liquid Black Quest's missions (and the Deepling
    // outfit's addons) follow the stages.
    bosstiary: ['Jaul', 'Tanjis', 'Obujos'],
    outfit: ['Deepling'],
  },
  {
    name: 'Demon Wars',
    wiki: 'Demon Wars World Change',
    location: 'Hero Cave, Edron',
    keyword: 'Demon War',
    // Lords spawn while a side has the advantage, princes while it dominates.
    achievement: ['Shaburak Nemesis', 'Askarak Nemesis'],
    bestiary: ['Shaburak Lord', 'Shaburak Prince', 'Askarak Lord', 'Askarak Prince'],
  },
  {
    name: 'Hive Born',
    wiki: 'Hive Born World Change',
    location: 'Quirefang',
    keyword: 'Hive',
    // Stage 3: the western inner Hive (its bosses and the outfit room) and Ladybugs on the surface.
    bosstiary: ['Chopper', 'Fleshslicer', 'Maw', 'Mindmasher', 'Rotspit', 'Shadowstalker'],
    bestiary: ['Ladybug'],
    mount: ['Lady Bug'],
    outfit: ['Insectoid'],
  },
  {
    name: 'Horse Station',
    wiki: 'Horse Station World Change',
    location: 'East of Thais',
    keyword: 'Horses',
    // While the horses are loose. Renting one is the other state, and isn't a mount to keep.
    bestiary: ['Wild Horse'],
    mount: ['War Horse'],
  },
  {
    name: 'Insectoid Invasion',
    wiki: 'Insectoid Invasion World Change',
    location: 'Greenshore',
    bestiary: ['Insectoid Scout'],
  },
  {
    name: 'Overhunting',
    wiki: 'Overhunting World Change',
    location: "Ab'Dendriel, Carlin and Femor Hills",
    keyword: 'Overhunting',
    // White Deer while they aren't overhunted, Starving Wolves while they are.
    bestiary: ['White Deer', 'Starving Wolf'],
    mount: ['Kingly Deer'],
  },
  {
    name: 'Steamship',
    wiki: 'Steamship World Change',
    location: 'Thais',
    keyword: 'Steamship',
  },
  {
    name: 'Swamp Fever',
    wiki: 'Swamp Fever World Change',
    location: 'Venore',
    keyword: 'Swamp Fever',
    // Feverish Citizens drop the Afflicted outfit's cloth; Ottokar's Belongings of a Deceased hold
    // the Slug Drug that tames the Tiger Slug.
    bestiary: ['Feverish Citizen'],
    outfit: ['Afflicted'],
    mount: ['Tiger Slug'],
  },
  {
    name: 'The Fire-Feathered Serpent',
    wiki: 'The Fire-Feathered Serpent World Change',
    location: 'Seacrest Grounds',
    keyword: 'Sea Serpent',
    // While the Serpent is awake: the Renegade Quaras and the quest's last mission.
    achievement: ['Mind the Step!', 'Snake Charmer'],
    bestiary: [
      'Renegade Quara Constrictor',
      'Renegade Quara Hydromancer',
      'Renegade Quara Mantassin',
      'Renegade Quara Pincher',
      'Renegade Quara Predator',
    ],
    quest: ['Twenty Miles Beneath the Sea'],
  },
  {
    name: "The Mage's Tower",
    wiki: "The Mage's Tower World Change",
    location: 'Zao Steppe',
    keyword: 'Mage Tower',
    bosstiary: ['Raging Mage'],
    bestiary: ['Yielothax'],
    mount: ['Uniwheel'],
  },
  {
    name: "The Mummy's Curse",
    wiki: "The Mummy's Curse World Change",
    location: 'Horestis Tomb, Ankrahmun',
    keyword: 'Horestis',
    bosstiary: ['Horestis'],
    // Tamed from a Sandstone Scorpion, which lives in the tombs anyway.
    mount: ['Scorpion King'],
  },
  {
    name: "Their Master's Voice",
    wiki: "Their Master's Voice World Change",
    location: 'Mad Mage Dungeon, Edron',
    keyword: "Master's Voice",
    // The servants come in waves once the fungus is cleaned, then the Mad Mage.
    bosstiary: ['Mad Mage'],
    bestiary: ['Iron Servant', 'Golden Servant', 'Diamond Servant'],
    outfit: ['Elementalist'],
  },
  {
    name: 'Thornfire',
    wiki: 'Thornfire World Change',
    location: 'Shadowthorn',
    keyword: 'Thornfire',
    // While Shadowthorn burns: Thornfire Wolves turn into Crystal Wolves in the bog water.
    achievement: ['Firefighter'],
    bestiary: ['Firestarter', 'Thornfire Wolf', 'Crystal Wolf'],
    mount: ['Crystal Wolf (Mount)'],
  },
  {
    name: 'Twisted Waters',
    wiki: 'Twisted Waters World Change',
    location: 'Lake Equivocolao, Tiquanda',
    keyword: 'Twisted Waters',
    // The Shimmer Swimmer is a fish, not something we track.
    achievement: ['Biodegradable'],
  },
]
