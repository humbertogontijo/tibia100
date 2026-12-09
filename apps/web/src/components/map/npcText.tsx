/** NPC bits several map pieces share: the look, and what to say about the travelling traders. */
import { memo, useMemo } from 'react'
import type { MapNpcSpot } from '../../data/mapNpcs'
import { creatureLook } from '../../lib/outfitRender'
import { LookSprite } from '../LookSprite'
import type { useT } from '../../i18n'

type T = ReturnType<typeof useT>

/** Where a travelling NPC is, in a few words, for search hints; null for the others. */
export function npcHint(t: T, n: MapNpcSpot): string | null {
  if (n.traveler === 'rashid') return t('map.rashidHint', { town: n.town ?? '' })
  if (n.traveler === 'yasir') return n.maybe && n.maybe > 1 ? t('map.yasirMaybe', { town: n.town ?? '' }) : t('map.yasirHint', { town: n.town ?? '' })
  return null
}

/** What the panel says about a travelling NPC once picked. */
export function travelerNote(t: T, n: MapNpcSpot): string {
  if (n.traveler === 'rashid') return t('map.rashidNote', { town: n.town ?? '' })
  return n.maybe && n.maybe > 1 ? t('map.yasirNoteMaybe', { n: n.maybe }) : t('map.yasirNote', { town: n.town ?? '' })
}

// Memoized: the sprites keep their props while the map pans.
export const NpcLook = memo(function NpcLook({ look, name }: { look: number[]; name: string }) {
  const value = useMemo(() => creatureLook(look), [look])
  return <LookSprite look={value} still fallback={null} alt={name} />
})
