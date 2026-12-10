/**
 * Tibia's 24 mini world changes and what each one offers, written by hand from TibiaWiki (each
 * page's infobox and its /Spoiler page), checked 2026-12-08.
 *
 * What counts as an offer, and nothing else:
 * - a reward the wiki names (achievements, a mount to tame),
 * - a boss that only shows up while the change is on, or that the wiki names as its reward,
 * - a creature that only lives where the change happens and only while it's on.
 *
 * A creature met there that also lives elsewhere (the Hyaenas and Sandcrawlers around the nomads,
 * the Poison Spiders at the Spider Nest, the Roshamuul creatures on the Nightmare Isles) isn't
 * something the change offers, so it isn't listed.
 *
 * Creatures are named by their wiki page ("Nomad (Blue)"), everything else by its catalog name.
 * The site build fails when a name doesn't resolve, so a rename on the wiki can't drop one quietly.
 */

export type MiniWorldChangeSource = {
  /** As the World Board, and Observer, call it. */
  name: string
  wiki: string
  /** Its variants and areas, which Observer may name instead ("Nightmare River", "Hunter Camp"). */
  aliases?: string[]
  /** The town crier's messages (the wiki's "Messages" section). */
  messages: string[]
  location: string
  achievement?: string[]
  bestiary?: string[]
  bosstiary?: string[]
  mount?: string[]
}

export const MINI_WORLD_CHANGES: MiniWorldChangeSource[] = [
  {
    name: 'Bank Robbery',
    wiki: 'Bank Robbery Mini World Change',
    location: "Ab'Dendriel, Carlin, Thais or Venore",
    messages: [
      'Several banks in major coastal towns are being robbed! The thieves are still on the loose!',
      "Hear ye! Hear ye! Stand and deliver! That's what they shout, robbing banks in main's coastal towns and then hide out. Catch the thieves and make us proud, bring back the gold to please the crowd!",
    ],
    achievement: ['Honest Finder', 'Goldhunter'],
    // One thief per robbed town.
    bosstiary: ['Jesse the Wicked', 'Elvira Hammerthrust', 'Robby the Reckless', 'Mornenion'],
  },
  {
    name: 'Bored',
    wiki: 'Bored Mini World Change',
    location: 'Green Claw Swamp',
    messages: [
      'Sharpen your sword! The witch Wyda seems to be bored so pay her a visit!',
      'Hear ye! Hear ye! The witch Wyda seems to be bored. Pay her a visit but sharpen your sword. She might come up with a terrible surprise, are you brave enough to believe your eyes?',
    ],
    achievement: ["Someone's Bored", 'Torn Treasures'],
  },
  {
    name: 'Chakoya Iceberg',
    wiki: 'Chakoya Iceberg Mini World Change',
    location: 'Northern Tiquanda',
    messages: [
      'A big iceberg has been washed up at the coast north of Port Hope. It seems to be inhabited by strange white furballs.',
      "A floating vessel of ice is not at all nice when it brings unbidden friends to Port Hope's lands.",
    ],
    // The iceberg is one of the Cartography 101 Quest's landmarks (the quest's achievement; the
    // quest itself isn't one we track). Its Chakoyas live around Svargrond too.
    achievement: ['Cartography 101'],
  },
  {
    name: 'Chyllfroest',
    wiki: 'Chyllfroest Mini World Change',
    location: 'Chyllfroest',
    messages: [
      'An ice bridge now connects Svargrond to a frosty island, where monsters and a strange frozen creature have been sighted.',
      'An icy bridge reaches toward an isle of frost and hidden fire, with cold-hearted monsters grim and dire.',
    ],
    // The only way to tame one. Its creatures (Yetis included) all live elsewhere too.
    mount: ['Ursagrodon'],
  },
  {
    name: "Devovorga's Essence",
    wiki: "Devovorga's Essence Mini World Change",
    location: 'Vengoth',
    messages: [
      'In case you have some spare tentacle pieces, you can now use Devovorga\'s very essence to enter a boss lair!',
      "Hear ye! Hear ye! Use Devovorga's Essence to fight an evil presence! Trade your every tentacle piece, to enter a boss' lair with ease!",
    ],
    achievement: ['Slayer of Anmothra', 'Slayer of Irahsae', 'Slayer of Teneshpar', 'Slayer of Chikhaton', 'Slayer of Phrodomo'],
    bosstiary: ['Anmothra', 'Irahsae', 'Teneshpar', 'Chikhaton', 'Phrodomo'],
  },
  {
    name: 'Down the Drain',
    wiki: 'Down the Drain Mini World Change',
    location: 'Outlaw Camp',
    messages: [
      'The river south of the outlaw camp is flooding. A small island there should now be reachable safely.',
      "Hear ye! Hear ye! A river is flooding, south of the outlaw base. Explore a new isle, an unknown place. Don't be afraid, but ready your blade.",
    ],
    // Its Water Elementals live in many other places.
    achievement: ['Down the Drain'],
  },
  {
    name: 'Fire from the Earth',
    wiki: 'Fire from the Earth Mini World Change',
    location: 'Goroma',
    messages: [
      'The volcano on Goroma sends his fiery message into the sky. A lot of creatures are flooding the lands together with its lava.',
      // The World Board's wording.
      'The volcano on Goroma sends its fiery message into the sky. A lot of creatures are flooding the lands together with its lava.',
      'Hear ye! Hear ye! The volcano on Goroma is spitting fire. Creatures are spawning, strong and dire. Lava is heading up the land. Adventurer, be careful or it will be your last stand!',
    ],
    // Its creatures (Dragonlings included) also live in the Fury Dungeon and elsewhere.
    achievement: ['Fire from the Earth'],
    mount: ['Dragonling (Mount)'],
  },
  {
    name: 'Fury Gates',
    wiki: 'Fury Gates Mini World Change',
    location: 'Fury Dungeon',
    messages: [
      'A fiery fury gate has opened near one of the major cities somewhere in Tibia.',
      'Hear ye! Hear ye! A fiery gate has opened, threatening a city! Guard the people frightened, their death would be a pity!',
    ],
    bosstiary: ['Furyosa'],
  },
  {
    name: 'Grimvale',
    wiki: 'Grimvale Mini World Change',
    aliases: ['Full Moon'],
    location: 'Grimvale',
    messages: [
      'The full moon has a strange impact on the island of Grimvale. The small forest there seems darker, filled with nightly howls.',
      "The full moon pale has risen over Grimvale. Help lift the curse, you won't be off worse!",
    ],
    // Its were-creatures also live in the Edron Lycanthropes Cave and the Last Sanctum.
    bosstiary: ['Feroxa', 'Owin (Creature)'],
  },
  {
    name: 'Hive Outpost',
    wiki: 'Hive Outpost Mini World Change',
    location: 'Hive Outpost (Vandura)',
    messages: [
      'A hive infestation has been sighted south-west of Liberty Bay! An unnerving humming and buzzing is filling the air.',
      "A chitinous Hive outpost has been located on Liberty Bay's coast. Make sure those locusts are toast!",
    ],
    // The rare bosses its reward names. Its Hive Born also live in The Hive.
    bosstiary: ['The Manhunter', 'The Mean Masher', 'The Hungerer'],
  },
  {
    name: 'Jungle Camp',
    wiki: 'Jungle Camp Mini World Change',
    aliases: ['Hunter Camp', 'Dworc Camp'],
    location: 'Hunter Camp / Dworc Camp (Tiquanda)',
    messages: [
      'Strange sounds echo through Trapwood as hunters and dworcs fight over the holy grounds and the game that roams there.',
      "Beware of Tiquanda's dworcs, you all! In their voodoo circle, heads will fall!",
      'Hunters in the Tiquanda jungle have made camp, behaving like tramps!',
    ],
    // One boss per side.
    bosstiary: ['Arthom the Hunter', 'Oodok Witchmaster'],
  },
  {
    name: 'Kingsday',
    wiki: 'Kingsday Mini World Change',
    location: 'Thais',
    messages: [
      "Hail to the King! It's Kingsday in Thais, join the celebration!",
      'Hear ye! Hear ye! It is Kingsday, people, let us celebrate and sing! Decorate Thais and let the bells ring! Come to the arena to hear the swords cling. Let us rejoice! Hail to the King!',
    ],
    // Its arena raids bring creatures that all live elsewhere.
    achievement: ['Loyal Subject'],
  },
  {
    name: 'Lumberjack',
    wiki: 'Lumberjack Mini World Change',
    location: 'Fields of Glory',
    messages: [
      "Looks like the Queen's own royal trees are being cut down! The lumberjacks responsible shall be put to justice.",
      "Hear ye! Hear ye! North of the Queen's town, the royal trees are cut down. Will you deal with the suspect or report such kind of disrespect?",
    ],
    achievement: ['Whistle-Blower'],
  },
  {
    name: 'Nightmare Isles',
    wiki: 'Nightmare Isles Mini World Change',
    aliases: ['Nightmare River', 'Nightmare Coast', 'Nightmare in the Tar Pits'],
    location: 'Nightmare Isles',
    messages: [
      'A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the river near Drefia!',
      "Near Drefia's mountains, a storm has revealed the entry to a nightmare that can't be sealed. Horrible creatures there spell instant death to all young adventurers who dare take a breath!",
      'A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the northernmost coast!',
      "Near Darashia's coast, a storm has revealed the entry to a nightmare that can't be sealed. Horrible creatures there spell instant death to all young adventurers who dare take a breath!",
      'A sandstorm travels through Darama, leading to isles full of deadly creatures inside a nightmare. Avoid the Ankrahmun tar pits!',
      "In Ankrahmun's desert, a storm has revealed the entry to a nightmare that can't be sealed. Horrible creatures there spell instant death to all young adventurers who dare take a breath!",
    ],
    // Reward: the Nightmare Teddy (an item). Its creatures all live in Roshamuul too.
  },
  {
    name: 'Nomads',
    wiki: 'Nomads Mini World Change',
    location: "Kha'labal",
    messages: [
      "Nomads travel the eternal sands of Ankrahmun's desert. There must be a camp somewhere.",
      "Hear ye! Hear ye! Ankrahmun's desert is the nomads' land. Find their camp in the golden sand, and a treasure may be close at hand!",
    ],
    achievement: ['Chest Robber'],
    // "The creatures you'll find in this world change and only during this world change."
    bestiary: ['Nomad (Blue)', 'Nomad (Female)'],
  },
  {
    name: 'Noodles is Gone',
    wiki: 'Noodles is Gone Mini World Change',
    location: 'Thais',
    messages: [
      'Not again! Noodles has taken some royal freedom and left the castle, after him in the name of the king!',
      'Hear ye! Hear ye! Noodles is gone, the King in despair! Find the little rascal, look everywhere. Bring him back to get rewarded for your care!',
    ],
    achievement: ['Dog Sitter'],
  },
  {
    name: 'Oriental Trader',
    wiki: 'Oriental Trader Mini World Change',
    location: 'Ankrahmun, Carlin or Liberty Bay',
    messages: [
      'Oriental ships sighted! A trader for exotic creature products may currently be visiting Carlin, Ankrahmun or Liberty Bay.',
      'Hear ye! Hear ye! What a lucky and beautiful day! Visit Carlin, Ankrahmun, or Liberty Bay. Yasir, the oriental trader might be there. Gather your creature products, for this chance is rare.',
    ],
    achievement: ['Si, Ariki!'],
  },
  {
    name: 'Poacher Caves',
    wiki: 'Poacher Caves Mini World Change',
    location: 'Poacher Caves (Ferngrims Gate)',
    messages: [
      'The wild animals north of the Green Claw Swamp clearly dominate the area. But poachers come here to hunt them.',
      'Wild animals roam beneath the loam of the Orc Lands. The hunters need some helping hands!',
      'Poachers are ravaging the wildlife north of the Green Claw Swamp. But the animals seem to fight back!',
      'Poachers roam beneath the loam of the Orc Lands. The animals need vengeful pals!',
      'Poachers have slaughtered nearly all wild animals north of the Green Claw Swamp. But vengeful spirits show up there now!',
      'Ghostly animals roam beneath the loam of the Orc Lands. Poaching is stunted, hunters are hunted!',
    ],
    // Only in its gloomy variant; Gloom Wolves also live in the Tainted Caves.
    bestiary: ['Ghost Wolf'],
  },
  {
    name: 'River Runs Deep',
    wiki: 'River Runs Deep Mini World Change',
    location: 'Zao Steppe',
    messages: [
      'The river in Zao Steppe runs deep, there may be more fish than usual!',
      'Hear ye! Hear ye! In Zao Steppe the river runs deep. If you catch a strange fish it is yours to keep.',
    ],
    achievement: ['Desert Fisher'],
  },
  {
    name: 'Spider Nest',
    wiki: 'Spider Nest Mini World Change',
    aliases: ["Spider's Nest"],
    location: 'Thaian-Venorean Road, close to Venore',
    messages: [
      'A whole nest of spiders needs to be exterminated as Mamma Longlegs is on the loose.',
      'Hear ye! Hear ye! Mamma Longlegs will not rest while she guards her cosy nest. Exterminate its kin in there to finally get rid of her.',
    ],
    // Mamma Longlegs is a boss but has no Bosstiary entry.
    achievement: ['Nestling'],
  },
  {
    name: 'Spirit Grounds',
    wiki: 'Spirit Grounds Mini World Change',
    aliases: ['Spirit Gate Darama', 'Spirit Gate Ghostlands', 'Spirit Gate Vengoth'],
    location: 'Spirit Grounds',
    messages: [
      'Adventurers have told of a Spirit Gate in the Daramian mountains. Fight the restless undead!',
      'Hear ye! Hear ye! In Darashia, a gate has opened to the spirit ground, where nightmares, banshees and ghouls abound!',
      'Adventurers have told of a Spirit Gate in the Ghostlands. Fight the restless undead!',
      'Hear ye! Hear ye! In the Ghostlands, a gate has opened to the spirit ground, where nightmares, banshees and ghouls abound!',
      'Adventurers have told of a Spirit Gate in Vengoth. Fight the restless undead!',
      'Hear ye! Hear ye! In Vengoth, a gate has opened to the spirit ground, where nightmares, banshees and ghouls abound!',
    ],
    // "Simply a place to hunt": no known objectives or achievements.
  },
  {
    name: 'Stampede',
    wiki: 'Stampede Mini World Change',
    location: 'Tiquanda',
    messages: [
      'Stampede! The Ape God has stirred up Tiquanda\'s elephants again!',
      "Hear ye! Hear ye! Tiquanda's elephants are terrified, the Ape God's footsteps are a scary sight. So hunt for their tusks while they are filled with fright!",
    ],
    achievement: ['Trail of the Ape God'],
    bestiary: ['Terrified Elephant'],
  },
  {
    name: 'Thawing',
    wiki: 'Thawing Mini World Change',
    location: 'Svargrond',
    messages: [
      'Judging by the unnerved mammoths in Svargrond, enough snow has melted away to reveal some very special flora.',
      'Hear ye! Hear ye! Mammoths silently watch as the snow melts away. It reveals special flowers which are not meant to stay. Grow their seeds to brighten up your day!',
    ],
    achievement: ['Ice Harvester'],
  },
  {
    name: 'Warpath',
    wiki: 'Warpath Mini World Change',
    location: 'Jakundaf Desert, Carlin or Femor Hills',
    messages: [
      'Bibby Bloodbath and her crew are roaming the lands, destroying everything in their path.',
      'Hear ye! Hear ye! Bibby is back with blood as her track! Wreaking havoc on her path, let her feel your wrath!',
    ],
    achievement: ["Bibby's Bloodbath"],
    bosstiary: ['Bibby Bloodbath'],
  },
]
