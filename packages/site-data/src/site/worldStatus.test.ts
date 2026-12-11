import { describe, expect, test } from 'bun:test'
import { GUIDE_ANSWERS } from '@tibia100/shared/worldStatus'
import { WORLD_CHANGES } from './worldChanges.data.ts'

// The guide answers name the world changes this list has, so the site can show them.
describe('world status names', () => {
  test('every world change a guide knows, by its name and keyword', () => {
    const asked = WORLD_CHANGES.filter((w) => w.keyword)
    expect(GUIDE_ANSWERS.map((g) => g.change).sort()).toEqual(asked.map((w) => w.name).sort())
    for (const w of asked) expect(GUIDE_ANSWERS.find((g) => g.change === w.name)!.keywords[0]!.toLowerCase()).toBe(w.keyword!.toLowerCase())
  })

})
