/**
 * The link for some events, ready to copy: signed with the key made here when the player has one
 * (so whoever opens it sees who sent it), unsigned otherwise. Signing needs the Nostr bundle; it
 * only loads when there is such a key.
 */
import { useEffect, useMemo, useState } from 'react'
import { localSecret, useNostrSettings } from '../nostr/settings'
import type { ShareEvent } from './event'
import { linkFor } from './link'

export function useShareLink(events: ShareEvent[] | null): string | null {
  const { signer } = useNostrSettings()
  const signs = signer === 'local' && !!localSecret()
  const unsigned = useMemo(() => (events?.length ? linkFor(events) : null), [events])
  const [signed, setSigned] = useState<{ for: ShareEvent[]; link: string } | null>(null)
  useEffect(() => {
    if (!signs || !events?.length) return
    let live = true
    void import('../nostr/client').then((c) => {
      if (live) setSigned({ for: events, link: linkFor(events.map(c.signSilently)) })
    })
    return () => {
      live = false
    }
  }, [signs, events])
  if (!unsigned) return null
  return signs && signed?.for === events ? signed.link : unsigned
}
