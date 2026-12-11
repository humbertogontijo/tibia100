/**
 * `/s#…`: every share link the site makes (`share/link.ts`). The fragment carries one or more
 * events; this page checks them (signatures included) and shows what they are, by kind:
 *
 * - a player's day on a world (the same post the network carries, `share/kinds/day.ts`): to add
 *   (`SharedDay.tsx`);
 * - a character snapshot: to view and save (`Character.tsx`);
 * - a collection: to view and save a copy (`Collections.tsx`).
 *
 * A signed link says who sent it, with a way to follow them. Nothing is kept by opening a link.
 * `/n/…` shows a post other Nostr apps link to the same way ({@link NostrPostPage}).
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import type { SharedStamp } from '@tibia100/tibia-observer'
import { AuthorName } from '../components/NostrAuthor'
import { useNostrSettings } from '../nostr/settings'
import { serverDay } from '../share/day'
import { KIND } from '../share/event'
import { characterCodec } from '../share/kinds/character'
import { collectionCodec } from '../share/kinds/collection'
import { dayCodec } from '../share/kinds/day'
import { readLink, type LinkEvent } from '../share/link'
import { PageSkeleton, SharedCharacterView } from './Character'
import { SharedCollectionView } from './Collections'
import { SharedDayView } from './SharedDay'
import { useT } from '../i18n'

export function SharePage() {
  const { hash } = useLocation()
  const [read, setRead] = useState<{ hash: string; events: LinkEvent[] | null } | null>(null)
  useEffect(() => {
    let live = true
    readLink(hash.replace(/^#/, ''))
      .catch(() => null)
      .then((events) => live && setRead({ hash, events }))
    return () => {
      live = false
    }
  }, [hash])
  if (!read || read.hash !== hash) return <PageSkeleton />
  return <ShareView events={read.events ?? []} />
}

/**
 * `/n/<naddr|nevent|note>`: a post another Nostr app linked to (NIP-89: the site says it opens our
 * day posts, `scripts/nip89-handler.ts`). Read from the relays, then shown like a link.
 */
export function NostrPostPage() {
  const { code = '' } = useParams()
  const [read, setRead] = useState<{ code: string; events: LinkEvent[] } | null>(null)
  useEffect(() => {
    let live = true
    import('../nostr/client')
      .then((m) => m.fetchCoded(code))
      .catch(() => null)
      .then((e) => live && setRead({ code, events: e ? [{ ...e, signed: true }] : [] }))
    return () => {
      live = false
    }
  }, [code])
  if (!read || read.code !== code) return <PageSkeleton />
  return <ShareView events={read.events} />
}

function ShareView({ events }: { events: LinkEvent[] }) {
  const now = useMemo(() => Date.now(), [])
  const of = (kind: number) => events.filter((e) => e.kind === kind)

  const character = of(KIND.character)[0]
  const c = character && characterCodec.fromEvent(character, now)
  if (c) return <From event={character}><SharedCharacterView shared={c} /></From>

  const collection = of(KIND.collection)[0]
  const coll = collection && collectionCodec.fromEvent(collection, now)
  if (coll) return <From event={collection}><SharedCollectionView shared={coll} /></From>

  const post = of(KIND.day)[0]
  if (post) {
    const day = dayCodec.fromEvent(post, now)
    // A day's link is good until server save: what it says is about that day only.
    if (!day || day.day !== serverDay(now)) return <Broken reason="expired" />
    const from: SharedStamp = { via: 'link', pubkey: post.signed ? (post.pubkey ?? null) : null, name: null }
    return (
      <From event={post}>
        <SharedDayView shared={day} from={from} />
      </From>
    )
  }

  return <Broken reason="bad" />
}

/** "Sent by …" above what a signed link carries; nothing for an unsigned one. */
function From({ event, children }: { event: LinkEvent; children: React.ReactNode }) {
  const t = useT()
  const { followed } = useNostrSettings()
  if (!event.signed || !event.pubkey) return <>{children}</>
  return (
    <>
      <p className="muted small share-from shared-by">
        {t('share.sentBy')} <AuthorName author={{ pubkey: event.pubkey, name: null, followed: followed.includes(event.pubkey) }} />
      </p>
      {children}
    </>
  )
}

function Broken({ reason }: { reason: 'bad' | 'expired' }) {
  const t = useT()
  return (
    <div className="empty card">
      <h3>{t(reason === 'expired' ? 'share.expired' : 'share.broken')}</h3>
      <p>{t(reason === 'expired' ? 'share.expiredText' : 'share.brokenText')}</p>
      <Link to="/" className="btn mt-16">
        {t('char.goHome')}
      </Link>
    </div>
  )
}
