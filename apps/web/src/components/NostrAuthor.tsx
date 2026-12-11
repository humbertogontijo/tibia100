/**
 * Who shared something on the network: their verified character name, or a short key. A menu followers
 * (public: their shares come first, here and in everyone's ranking) or mutes them (kept here) (`nostr/settings.ts`); both are kept on this device.
 */
import type { SharedStamp } from '@tibia100/tibia-observer'
import type { Author } from '../nostr/trust'
import { addressOf, useChangedSinceVote, useMyVote, type Vote } from '../data/votes'
import { mutePlayer, followPlayer, voteOn } from '../nostr/hooks'
import { nostrSettings, shortKey, useNostrSettings } from '../nostr/settings'
import { IconBellOff, IconCheck, IconFollow } from './icons'
import { Menu } from './ui'
import { useT } from '../i18n'

/**
 * Follows or unfollows a player. A follow is public (it ranks sharers for everyone) and signed: the first
 * one without a key asks first, then makes one here.
 */
export function useFollowToggle(): (pubkey: string, on: boolean) => void {
  const t = useT()
  return (pubkey, on) => {
    if (on && nostrSettings().signer == null && !window.confirm(t('follow.confirm'))) return
    void followPlayer(pubkey, on)
  }
}

/**
 * A player's name; it opens Follow, 👍 Right / 👎 Wrong on their day (when it came from the network,
 * `author.ref`), and Mute.
 */
export function AuthorName({ author }: { author: Author }) {
  const t = useT()
  const follow = useFollowToggle()
  const label = author.name ?? shortKey(author.pubkey)
  const mine = useMyVote(author.ref ? addressOf(author.ref) : '')
  const changed = useChangedSinceVote(author.ref)
  const vote = (v: Vote) => {
    if (!author.ref) return
    if (nostrSettings().signer == null && !window.confirm(t('vote.confirm'))) return
    void voteOn(author.ref, mine === v ? null : v)
  }
  return (
    <Menu
      trigger={(toggle) => (
        <button
          type="button"
          className="link-button author-name"
          onClick={toggle}
          title={author.name ? t('nostr.verifiedAs', { name: author.name }) : t('nostr.unverified')}
        >
          {author.followed && (
            <span className="author-follow" aria-label={t('nostr.following')}>
              <IconFollow filled />{' '}
            </span>
          )}
          {label}
          {author.name && <span aria-hidden> ✓</span>}
        </button>
      )}
    >
      <button type="button" role="menuitem" onClick={() => follow(author.pubkey, !author.followed)}>
        <IconFollow filled={!author.followed} /> {author.followed ? t('nostr.unfollow') : t('nostr.follow')}
      </button>
      {author.ref &&
        (['right', 'wrong'] as const).map((v) => (
          <button key={v} type="button" role="menuitemcheckbox" aria-checked={mine === v} className={mine === v ? 'on' : undefined} onClick={() => vote(v)} title={t(v === 'right' ? 'vote.rightTitle' : 'vote.wrongTitle')}>
            <span aria-hidden>{v === 'right' ? '👍' : '👎'}</span> {t(v === 'right' ? 'vote.dayRight' : 'vote.dayWrong')}
            {mine === v && <IconCheck />}
            {mine === v && changed && <span className="vote-changed small">{t('vote.changed')}</span>}
          </button>
        ))}
      <button type="button" role="menuitem" className="danger" onClick={() => mutePlayer(author.pubkey)}>
        <IconBellOff /> {t('nostr.mute')}
      </button>
    </Menu>
  )
}

/**
 * The stamp on something another player shared: "shared by Knightly ✓" (their name opens the follow
 * and mute menu), or "from a link" when an unsigned link brought it.
 */
export function SharedStampLabel({ stamp }: { stamp: SharedStamp }) {
  const t = useT()
  const { followed } = useNostrSettings()
  if (!stamp.pubkey) return <span className="muted shared-by">{t(stamp.via === 'link' ? 'stamp.link' : 'stamp.someone')}</span>
  return (
    <span className="muted shared-by">
      {t(stamp.via === 'link' ? 'stamp.linkBy' : 'stamp.by')} <AuthorName author={{ pubkey: stamp.pubkey, name: stamp.name, followed: followed.includes(stamp.pubkey), ref: stamp.ref }} />
    </span>
  )
}
