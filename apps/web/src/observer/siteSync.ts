import { useEffect } from 'react'
import { observerSend } from './engine'

/**
 * Tell the Observer engine which characters are saved on the site (most recently updated first), so
 * it watches their worlds on Observer. Sent when the list of names/worlds changes; the engine decides
 * whether anything on Observer has to change (nothing happens until an account is linked).
 */
export function useSyncSiteCharacters(characters: { name: string; world: string; updatedAt: string }[]) {
  const payload = JSON.stringify(
    [...characters]
      .filter((c) => c.world.trim())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({ name: c.name, world: c.world })),
  )
  useEffect(() => {
    observerSend({ type: 'syncSiteCharacters', characters: JSON.parse(payload) }).catch(() => {})
  }, [payload])
}
