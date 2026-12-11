/**
 * A character snapshot (kind 36102): someone else views it and can save a copy to compare. Links
 * only. `content` is the character as `characterPayload` packs it (JSON); `d` is
 * `character:<name>`, lowercase.
 */
import type { Character } from '../../data/characters'
import { normalizeName } from '../../data/lookup'
import { characterFromPayload, characterPayload } from '../../lib/share'
import { KIND, seconds, type ShareCodec } from '../event'

export const characterCodec: ShareCodec<Character> = {
  kind: KIND.character,
  toEvent(c, nowMs) {
    return {
      kind: KIND.character,
      created_at: seconds(nowMs),
      tags: [
        ['d', `character:${normalizeName(c.name)}`],
        ['name', c.name],
        ...(c.world ? [['world', c.world]] : []),
        ['alt', `Tibia100 character snapshot: ${c.name}`],
      ],
      content: JSON.stringify(characterPayload(c)),
    }
  },
  fromEvent(e) {
    if (e.kind !== KIND.character) return null
    try {
      return characterFromPayload(JSON.parse(e.content))
    } catch {
      return null
    }
  },
}
