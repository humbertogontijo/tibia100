/**
 * 👍 Right / 👎 Wrong on another player's shared day: a public vote on their day's post (NIP-25,
 * `+` / `-`). Votes build each player's standing (`nostr/shared.ts`), which orders the players and
 * so decides whose answer shows when they differ. The player's own vote is highlighted; pressing
 * it again takes it back.
 */
import { useRef } from 'react'
import type { SharedRef, Votes } from '@tibia100/tibia-observer'
import { addressOf, useChangedSinceVote, useMyVote, type Vote } from '../data/votes'
import { voteOn } from '../nostr/hooks'
import { nostrSettings } from '../nostr/settings'
import { useT } from '../i18n'

export function VoteButtons({ target, votes }: { target: SharedRef; votes?: Votes }) {
  const t = useT()
  const mine = useMyVote(addressOf(target))
  const changed = useChangedSinceVote(target)
  // The counts were read with the vote the player had then; show their change at once.
  const then = useRef(mine)
  const count = (v: Vote) => (v === 'right' ? (votes?.right ?? 0) : (votes?.wrong ?? 0)) - Number(then.current === v) + Number(mine === v)
  const cast = (v: Vote) => {
    if (nostrSettings().signer == null && !window.confirm(t('vote.confirm'))) return
    void voteOn(target, mine === v ? null : v)
  }
  return (
    <span className="vote-buttons" role="group" aria-label={t('vote.label')}>
      {(['right', 'wrong'] as const).map((v) => (
        <button
          key={v}
          type="button"
          className={`vote ${v}${mine === v ? ' on' : ''}`}
          aria-pressed={mine === v}
          title={t(v === 'right' ? 'vote.rightTitle' : 'vote.wrongTitle')}
          onClick={(e) => {
            e.stopPropagation()
            cast(v)
          }}
        >
          <span aria-hidden>{v === 'right' ? '👍' : '👎'}</span> {t(v === 'right' ? 'vote.right' : 'vote.wrong')}
          {count(v) > 0 && <span className="vote-n">{count(v)}</span>}
        </button>
      ))}
      {changed && (
        <span className="vote-changed small" title={t('vote.changedTitle')}>
          {t('vote.changed')}
        </span>
      )}
    </span>
  )
}
