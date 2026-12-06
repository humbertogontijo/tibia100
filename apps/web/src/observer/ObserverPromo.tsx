/**
 * Where the site suggests linking Tibia Observer (besides its row and status dot in the account menu): a card on the
 * home page, and small hints next to the features that get better with it. All of them go to the
 * account page, and all of them disappear (or turn into a status) once it's linked.
 */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowRight, IconX } from '../components/icons'
import { useObserverLive } from './useObserver'

export const OBSERVER_PATH = '/account'

type Status = 'loading' | 'linked' | 'expired' | 'off'

export function useObserverStatus(): Status {
  const { linked, state } = useObserverLive()
  if (!state) return 'loading'
  if (linked) return 'linked'
  return state.expired ? 'expired' : 'off'
}

const BENEFITS: [string, string][] = [
  ['Now on your world', 'Raids, mini world changes and events on your characters’ worlds, next to what each character is still missing from them.'],
  ['Creature checker that knows', 'Events like Bewitched are picked up by themselves, so the boss timers are right without flipping switches.'],
  ['Alerts', 'A notification when something your characters care about starts, while tibia100 is open in a tab.'],
]

/**
 * What Observer adds and a button to link it; nothing once it's linked. `compact`: just the list,
 * for the account page, where the link form follows right below.
 */
export function ObserverPromo({ compact, className = '' }: { compact?: boolean; className?: string }) {
  const status = useObserverStatus()
  if (status === 'loading' || status === 'linked') return null
  if (compact) {
    return (
      <ul className="obs-promo-list obs-promo-compact">
        {BENEFITS.map(([title, text]) => (
          <li key={title}>
            <b>{title}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <section className={`card card-pad obs-promo ${className}`} aria-labelledby="home-observer">
      <div className="obs-promo-head">
        <div className="grow">
          <span className="eyebrow">Optional · free · about a minute</span>
          <h2 id="home-observer" className="section-title">
            {status === 'expired' ? 'Reconnect Tibia Observer' : 'Get more out of tibia100 with Tibia Observer'}
          </h2>
          <p className="muted small">
            Link the official Tibia companion service with an App Token from tibia.com. Nothing to install, and your session
            stays in this browser.
          </p>
        </div>
        <Link to={OBSERVER_PATH} className="btn btn-primary">
          {status === 'expired' ? 'Reconnect' : 'Connect Observer'} <IconArrowRight />
        </Link>
      </div>
      <ul className="obs-promo-list">
        {BENEFITS.map(([title, text]) => (
          <li key={title}>
            <b>{title}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function dismissedKey(id: string) {
  return `tibia100:observer-hint:${id}`
}

function readDismissed(id: string): boolean {
  try {
    return localStorage.getItem(dismissedKey(id)) === '1'
  } catch {
    return false
  }
}

/**
 * A one-line nudge next to a feature that works better with Observer. Hidden once linked, and for
 * good once dismissed (per hint).
 */
export function ObserverHint({ id, children }: { id: string; children: ReactNode }) {
  const status = useObserverStatus()
  const [dismissed, setDismissed] = useState(() => readDismissed(id))
  if (dismissed || status === 'loading' || status === 'linked') return null
  const dismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem(dismissedKey(id), '1')
    } catch {
      /* not remembered; hidden for this visit */
    }
  }
  return (
    <div className="obs-hint">
      <span className="obs-badge-dot" aria-hidden />
      <span className="grow">
        {children}{' '}
        <Link to={OBSERVER_PATH}>{status === 'expired' ? 'Reconnect Observer' : 'Connect Observer'}</Link>
      </span>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={dismiss} aria-label="Hide this tip" title="Hide this tip">
        <IconX />
      </button>
    </div>
  )
}
