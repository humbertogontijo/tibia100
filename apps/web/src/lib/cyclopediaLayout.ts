/**
 * Where things are in the client's Cyclopedia window, from its QML (the client's own layout):
 * every number here is a client pixel, measured from the page cut out of the window (`PAGE`).
 * Screenshot pixels are these times the window's scale (`s`: the window's width over 700), which
 * covers any monitor scaling (Retina 2x, Windows 125%…). The window's place on screen is found from
 * its frame (`locateCyclopedia`); colours aren't trusted to the unit, as capture and monitor profiles
 * shift them a little.
 *
 * Sources (client QML):
 * - TibiaDialog / TibiaDialogFrameWithCaption / TibiaStyle: a 4px frame, a 17px caption line, content
 *   inset 16 (dialogMarginBorder) and 29 from the top (17 + 16 - 4), 16 from the bottom.
 * - CyclopediaDialog: 700 wide; a 36px tab bar, 5 gap, a 420px content area, then a separator
 *   (2), 10 gap and a 20px button row. 538 tall in all, on every tab.
 * - TibiaDialogTabBar (compact): tabs are squares 34 wide (36 less a 1px border each side); the
 *   active one is 200 wide (dialogTabBarWiderWidth). Tab order: item info, monsters (bestiary),
 *   bonus effects, map, houses, character, bosstiary, boss slots, magical archive.
 * - MonstersDialog (class page): a GridView 5px in, 2px down, cells 132 x 125; each cell's frame
 *   (TibiaFrame2PixelUpFilledWithCaption) 2px in, 126 x 119, its caption 17 tall; the monster's
 *   66px button 19 under the frame's top, centred; "n / 3" (or the check icon) 5 under the button;
 *   the Animus Mastery and leader badges 1px inside the button's top corners.
 * - BosstiaryDialog: a 68px row (stars legend, filters), 5 gap, then a 1px frame whose GridView
 *   is 5px in; cards 159 x 151, 164 x 156 apart; each card's caption (17) is the boss's name, or "?"
 *   with no kills; its category icon (bane, archfoe, nemesis) 7 in and 22 down; at the bottom,
 *   7 in from each side, the kills bar (CreatureUnlockProgress, 14 tall: three segments 1 apart,
 *   the count centred on the middle one, green once complete, orange before) and 2 under it the
 *   stars (bronze, silver, gold once each stage is done).
 * - Text: Verdana 11px bold; captions #909090, dialog text #C0C0C0. Glyphs differ a little by OS.
 */

/** The whole window, and the page this reads out of it (dialog pixels). */
export const DIALOG = { w: 700, h: 538 } as const
/** The page cut from the window: under its title bar, the tab bar's top to the button row. */
export const PAGE = { x: 12, y: 30, w: 674, h: 506 } as const

/** The tab bar: tab k's left edge, and the active tab's width. */
export const TABS = { x: 4, y: 0, h: 34, pitch: 34, active: 200, count: 9 } as const
export const TAB = { monsters: 1, map: 3, bosstiary: 6 } as const

/** The content area under the tab bar. */
export const CONTENT = { x: 4, y: 40, w: 668, h: 420 } as const
/** The page number ("29 / 41") centred under the content, between the arrows (measured). */
export const PAGINATION = { x: 300, y: 438, w: 72, h: 14 } as const

/** A bestiary class page: the monsters' sprite buttons (5 x 3). */
export const MONSTER_GRID = {
  /** Slot 0's button, top-left. */
  x: CONTENT.x + 5 + 2 + 30,
  y: CONTENT.y + 2 + 2 + 19,
  pitchX: 132,
  pitchY: 125,
  button: 66,
  cols: 5,
  rows: 3,
} as const

/** A bosstiary page: the boss cards (4 x 2). */
export const BOSS_GRID = {
  /** Card 0, top-left. */
  x: CONTENT.x + 1 + 4,
  y: CONTENT.y + 68 + 5 + 1 + 4,
  w: 159,
  h: 151,
  pitchX: 164,
  pitchY: 156,
  cols: 4,
  rows: 2,
  /** Within a card. */
  caption: { x: 2, y: 0, w: 155, h: 17 },
  icon: { x: 7, y: 22, w: 12, h: 12 },
  bar: { x: 7, y: 120, w: 145, h: 14 },
} as const

export type Box = { x0: number; y0: number; x1: number; y1: number }

/** A layout box (client pixels, from `ox`, `oy`) in screenshot pixels at scale `s`. */
export function box(s: number, ox: number, oy: number, w: number, h: number): Box {
  return { x0: ox * s, y0: oy * s, x1: (ox + w) * s - 1, y1: (oy + h) * s - 1 }
}

/** Boss card `i`'s box on a page cut at scale `s`. */
export function bossCard(s: number, i: number): Box {
  const c = i % BOSS_GRID.cols
  const r = Math.floor(i / BOSS_GRID.cols)
  return box(s, BOSS_GRID.x + c * BOSS_GRID.pitchX, BOSS_GRID.y + r * BOSS_GRID.pitchY, BOSS_GRID.w, BOSS_GRID.h)
}

/** A part of boss card `card` (see `BOSS_GRID`), in screenshot pixels. */
export function inCard(s: number, card: Box, part: { x: number; y: number; w: number; h: number }): Box {
  return box(s, card.x0 / s + part.x, card.y0 / s + part.y, part.w, part.h)
}

/**
 * Where creatures are drawn (page pixels): they animate, so a still page doesn't look still there.
 * The bestiary class page's buttons, the boss cards' portraits (64px, centred over the bar, 10 under
 * the caption's margin: BosstiaryDialog's RaceAppearanceInstanceRenderer) and the monster page's
 * sprite (128px, 5 in, 5 under its caption: MonstersDialog's monsterSprite).
 */
export function spriteAreas(): { x: number; y: number; w: number; h: number }[] {
  const out: { x: number; y: number; w: number; h: number }[] = []
  for (let i = 0; i < MONSTER_GRID.cols * MONSTER_GRID.rows; i++)
    out.push({
      x: MONSTER_GRID.x + (i % MONSTER_GRID.cols) * MONSTER_GRID.pitchX,
      y: MONSTER_GRID.y + Math.floor(i / MONSTER_GRID.cols) * MONSTER_GRID.pitchY,
      w: MONSTER_GRID.button,
      h: MONSTER_GRID.button,
    })
  for (let i = 0; i < BOSS_GRID.cols * BOSS_GRID.rows; i++)
    out.push({
      x: BOSS_GRID.x + (i % BOSS_GRID.cols) * BOSS_GRID.pitchX + BOSS_GRID.bar.x + (BOSS_GRID.bar.w - 64) / 2,
      y: BOSS_GRID.y + Math.floor(i / BOSS_GRID.cols) * BOSS_GRID.pitchY + 17 + 5 + 10,
      w: 64,
      h: 64,
    })
  out.push({ x: CONTENT.x + 5, y: CONTENT.y + 17 + 5, w: 128, h: 128 })
  return out
}
