import { describe, expect, test } from 'bun:test'
import { BOARD_LINES, GUIDE_ANSWERS } from '@tibia100/shared/worldStatus'
import { MINI_WORLD_CHANGES } from './miniWorldChanges.data.ts'
import { WORLD_CHANGES } from './worldChanges.data.ts'

// The guide answers and board lines name the changes these lists have, so the site can show them.
describe('world status names', () => {
  test('every world change a guide knows, by its name and keyword', () => {
    const asked = WORLD_CHANGES.filter((w) => w.keyword)
    expect(GUIDE_ANSWERS.map((g) => g.change).sort()).toEqual(asked.map((w) => w.name).sort())
    for (const w of asked) expect(GUIDE_ANSWERS.find((g) => g.change === w.name)!.keywords[0]!.toLowerCase()).toBe(w.keyword!.toLowerCase())
  })

  test('every mini world change has a board line, and every board line a mini world change', () => {
    const names = new Set(MINI_WORLD_CHANGES.map((m) => m.name))
    for (const b of BOARD_LINES) expect(names.has(b.change)).toBe(true)
    expect(new Set(BOARD_LINES.map((b) => b.change))).toEqual(names)
  })
})
