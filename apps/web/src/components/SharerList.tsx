/**
 * Who shared something about a world today, one small card per player in a grid (searchable by
 * name): who they are (name, verified), Follow (public; with their followers), their standing from
 * votes on their day, and how much of each kind they shared. The picked card's share shows below
 * the grid with Today's tiles, and 👍 Right / 👎 Wrong for their whole day. One look for both
 * ways it arrives: Today's Network → Receive (from the network) and a share link (`pages/SharedDay.tsx`,
 * one sender).
 *
 * With `onAdd`, players are picked (the best-standing first) and everything they shared is added;
 * when two picked players differ on something, the one higher in the list wins. Without it the
 * list is only shown (automatic receiving already shows it on Today).
 */
import { useMemo, useState, type ReactNode } from 'react'
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification, SharedStamp, Votes } from '@tibia100/tibia-observer'
import { dreamScarBoss } from '../lib/rotations'
import { useActiveCharacter } from '../data/characters'
import { useCatalogState } from '../data/CatalogProvider'
import { shortKey, useNostrSettings } from '../nostr/settings'
import { WorldNow } from '../observer/WorldNow'
import { AuthorName, useFollowToggle } from './NostrAuthor'
import { IconCheck, IconFollow } from './icons'
import { GuideTiles } from './WorldChanges'
import { VoteButtons } from './VoteButtons'
import { locale, useT } from '../i18n'

const time = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

/** One player's share of a world's day. */
export type SharerOffer = {
  from: SharedStamp
  /** How they count (`nostr/trust.ts`): 2 followed, 1 verified, 0 proof of work; -1 a link's sender. */
  rank: number
  followed: boolean
  /** How many players follow them (weighted: someone you follow counts 3); none for a link's sender. */
  followers?: number
  /** Their standing with players: votes on their days, plus followers (`nostr/shared.ts`). */
  score?: number
  /** Players' votes on this day of theirs (from the network). */
  votes?: Votes
  lastAt: number
  guide: GuideReport[]
  miniWorldChanges: MiniWorldChangeNotification[]
  raidAnnouncements: RaidAnnouncementNotification[]
  events: EventNotification[]
  /** Share links only: the world's Dream Scar turn. */
  dreamScar?: number | null
}

const keyOf = (s: SharerOffer) => s.from.pubkey ?? 'link'
const raidCount = (s: SharerOffer) => new Set(s.raidAnnouncements.map((r) => r.raidId)).size

export function SharerList({
  world,
  sharers,
  onAdd,
  added,
  addLabel,
  extraActions,
  query = '',
}: {
  world: string
  sharers: SharerOffer[]
  /** Adds what the picked players shared, best first. */
  onAdd?: (picked: SharerOffer[]) => void
  /** Keys of players whose share is already added here. */
  added?: ReadonlySet<string>
  addLabel?: string
  /** More buttons for the action bar, on its left. */
  extraActions?: ReactNode
  /** Shows only players whose name (or key) matches. */
  query?: string
}) {
  const t = useT()
  const follow = useFollowToggle()
  const { followed: followingNow } = useNostrSettings()
  // Everyone not yet added starts picked when there's one; with many, the player chooses.
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(sharers.length === 1 ? sharers.filter((s) => !added?.has(keyOf(s))).map(keyOf) : []))
  // Whose share shows below the grid: none until a card is clicked (or the only one).
  const [open, setOpen] = useState<string | null>(sharers.length === 1 ? keyOf(sharers[0]!) : null)
  const q = query.trim().toLowerCase()
  const shown = q ? sharers.filter((s) => (s.from.name ?? '').toLowerCase().includes(q) || (s.from.pubkey ?? '').startsWith(q)) : sharers
  const chosen = sharers.filter((s) => picked.has(keyOf(s)))
  const previewed = sharers.find((s) => keyOf(s) === open)
  const toggle = (k: string) =>
    setPicked((p) => {
      const next = new Set(p)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  // One click on a card picks it and shows its share below; again, unpicks it and hides it.
  // Without picking, a click shows or hides its share.
  const click = (k: string) => {
    const on = onAdd ? !picked.has(k) : open !== k
    if (onAdd) toggle(k)
    if (on) setOpen(k)
    else if (open === k) setOpen(onAdd ? (chosen.map(keyOf).filter((x) => x !== k).at(-1) ?? null) : null)
  }
  const nameOf = (s: SharerOffer) => s.from.name ?? (s.from.pubkey ? shortKey(s.from.pubkey) : t('stamp.link'))

  return (
    <div className="sharers">
      {shown.length === 0 ? (
        <p className="muted small m-0">{t('sr.noMatch')}</p>
      ) : (
        <ul className={`sharer-grid${sharers.length === 1 ? ' single' : ''}`}>
          {shown.map((s) => {
            const k = keyOf(s)
            const counts = [
              s.guide.length > 0 && t('sr.guideN', { n: s.guide.length }),
              s.miniWorldChanges.length > 0 && t('sr.mwcN', { n: s.miniWorldChanges.length }),
              raidCount(s) > 0 && t('sr.raidN', { n: raidCount(s) }),
              s.events.length > 0 && t('sr.eventN', { n: s.events.length }),
              s.dreamScar != null && t('ti.dreamScar'),
            ].filter((x): x is string => !!x)
            // What the player just did shows at once; the network's count catches up on the next search.
            const mine = s.from.pubkey ? followingNow.includes(s.from.pubkey) : false
            const followers = (s.followers ?? 0) + Number(mine) - Number(s.followed)
            const net = s.votes ? s.votes.right - s.votes.wrong : 0
            const isAdded = added?.has(k)
            return (
              <li key={k} className={`sharer-card${picked.has(k) ? ' picked' : ''}${open === k ? ' open' : ''}`}>
                <button type="button" className="sharer-card-hit" aria-pressed={onAdd ? picked.has(k) : open === k} aria-label={nameOf(s)} onClick={() => click(k)} />
                <div className="sharer-card-top">
                  {onAdd && <span className={`sharer-check${picked.has(k) ? ' on' : ''}`} aria-hidden>{picked.has(k) && <IconCheck />}</span>}
                  <span className="sharer-name grow min-0" title={nameOf(s)}>
                    {s.from.pubkey ? <AuthorName author={{ pubkey: s.from.pubkey, name: s.from.name, followed: mine, ref: s.from.ref }} /> : t('stamp.link')}
                  </span>
                </div>
                <ul className="sharer-counts">
                  {counts.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                <div className="sharer-card-meta">
                  {s.from.pubkey && (
                    <button
                      type="button"
                      className={`sharer-follow${mine ? ' on' : ''}`}
                      aria-pressed={mine}
                      title={t(mine ? 'sr.unfollowTitle' : 'sr.followTitle')}
                      onClick={() => follow(s.from.pubkey!, !mine)}
                    >
                      <IconFollow filled={mine} /> {mine ? t('nostr.following') : t('nostr.follow')}
                      {followers > 0 && <span className="vote-n" title={t('sr.followersN', { n: followers })}>{followers}</span>}
                    </button>
                  )}
                  {net !== 0 && (
                    <span className={`sharer-votes${net > 0 ? ' up' : ' down'}`} title={t('sr.votesTitle')}>
                      {net > 0 ? '👍 +' : '👎 '}
                      {net}
                    </span>
                  )}
                  {isAdded && (
                    <span className="sharer-added" title={t('sr.added')}>
                      <IconCheck /> {t('sr.added')}
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {sharers.length > 1 && <p className="sharer-total muted small">{t('sr.playersN', { n: shown.length })}</p>}
      {previewed && (
        <section className="sharer-preview-box stack gap-8" aria-label={t('sr.previewOf', { name: nameOf(previewed) })}>
          {(sharers.length > 1 || previewed.from.ref) && (
            <div className="sharer-preview-head">
              <h4 className="sharer-section grow">{t('sr.previewOf', { name: nameOf(previewed) })}</h4>
              {previewed.from.ref && (
                <span className="sharer-day-vote">
                  <span className="muted small">{t('vote.dayAsk')}</span>
                  <VoteButtons target={previewed.from.ref} votes={previewed.votes} />
                </span>
              )}
            </div>
          )}
          <SharerPreview world={world} sharer={previewed} />
        </section>
      )}
      {(onAdd || extraActions) && (
        <div className="sharer-bar">
          {extraActions}
          <span className="grow" />
          {onAdd && (
            <button type="button" className="btn btn-primary" disabled={!chosen.length} onClick={() => onAdd(chosen)}>
              <IconCheck /> {addLabel ?? t('ti.add')}
              {sharers.length > 1 && chosen.length > 0 && ` · ${t('sr.fromN', { n: chosen.length })}`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Everything one player shared, with Today's tiles (a plain list until the catalog is here). */
function SharerPreview({ world, sharer: s }: { world: string; sharer: SharerOffer }) {
  const { catalog } = useCatalogState()
  const active = useActiveCharacter()
  const said = useMemo(() => Object.fromEntries(s.guide.map((g) => [g.change, g])), [s.guide])
  // Without its stamp: the row above already says who.
  const facts = useMemo(() => {
    const plain = <T extends { sharedBy?: unknown }>(x: T) => ({ ...x, sharedBy: undefined })
    return { miniWorldChanges: s.miniWorldChanges.map(plain), raidAnnouncements: s.raidAnnouncements.map(plain), events: s.events.map(plain) }
  }, [s])
  if (!catalog || !active) return <SharerPlainPreview world={world} sharer={s} />
  const character = { ...active, world }
  const hasFacts = facts.miniWorldChanges.length + facts.raidAnnouncements.length + facts.events.length > 0
  return (
    <div className="sharer-preview stack gap-8">
      <GuideTiles catalog={catalog} character={character} said={said} />
      {hasFacts && <WorldNow catalog={catalog} character={character} preview={facts} />}
      {s.dreamScar != null && <SharerPlainPreview world={world} sharer={{ ...s, guide: [], miniWorldChanges: [], raidAnnouncements: [], events: [] }} />}
    </div>
  )
}

/** Everything one player shared, as a read-only list. */
function SharerPlainPreview({ world, sharer: s }: { world: string; sharer: SharerOffer }) {
  const t = useT()
  const raids = useMemo(() => {
    const by = new Map<string, RaidAnnouncementNotification[]>()
    for (const r of s.raidAnnouncements) by.set(String(r.raidId), [...(by.get(String(r.raidId)) ?? []), r])
    return [...by.values()].map((stages) => stages.find((x) => x.subareaName) ?? stages[0]!)
  }, [s.raidAnnouncements])
  const section = (title: string, items: ReactNode[]) =>
    items.length > 0 && (
      <section className="stack gap-4">
        <h4 className="small muted sharer-section">{title}</h4>
        <ul className="ti-list shared-today-list">{items}</ul>
      </section>
    )
  return (
    <div className="sharer-preview stack gap-12">
      {section(
        t('wc.title'),
        s.guide.map((g) => (
          <li key={g.change}>
            <b>{g.change}</b> <span className="muted small">· {time(Date.parse(g.at))}</span>
            <q className="ti-quote">{g.says[0]}</q>
          </li>
        )),
      )}
      {section(
        t('world.mwc'),
        s.miniWorldChanges.map((m) => (
          <li key={m.notificationId}>
            <b>{m.title}</b>
            {m.body && <span className="muted small"> · {m.body}</span>}
          </li>
        )),
      )}
      {section(
        t('st.raids'),
        raids.map((r) => (
          <li key={r.raidId}>
            <b>{r.subareaName ? `${r.areaName} · ${r.subareaName}` : r.areaName}</b>
            <span className="muted small"> · {time(Date.parse(String(r.startDate || r.announcementDate)))}</span>
          </li>
        )),
      )}
      {section(
        t('st.events'),
        s.events.map((e) => (
          <li key={`${e.eventCategory}|${e.eventTitle}|${e.eventSubtitle}`}>
            <b>{e.eventTitle}</b>
            {e.eventSubtitle && <span className="muted small"> · {e.eventSubtitle}</span>}
          </li>
        )),
      )}
      {s.dreamScar != null &&
        section(t('ti.dreamScar'), [
          <li key="d">
            <b>{t('ti.dreamScarBoss', { boss: dreamScarBoss(world, Date.now(), s.dreamScar).boss })}</b>
            <span className="ti-quote">{t('ti.dreamScarNote', { world })}</span>
          </li>,
        ])}
    </div>
  )
}
