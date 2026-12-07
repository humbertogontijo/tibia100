/**
 * Where the site suggests linking Tibia Observer (besides its row and status dot in the account menu): a card on the
 * home page, and small hints next to the features that get better with it. All of them go to the
 * account page, and all of them disappear (or turn into a status) once it's linked.
 */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowRight, IconX } from '../components/icons'
import { useObserverLive } from './useObserver'
import { useT, type MessageKey } from '../i18n'

export const OBSERVER_PATH = '/account'

type Status = 'loading' | 'linked' | 'expired' | 'off'

export function useObserverStatus(): Status {
  const { linked, state } = useObserverLive()
  if (!state) return 'loading'
  if (linked) return 'linked'
  return state.expired ? 'expired' : 'off'
}

const BENEFITS: [MessageKey, MessageKey][] = [
  ['promo.b1', 'promo.b1Text'],
  ['promo.b2', 'promo.b2Text'],
  ['promo.b3', 'promo.b3Text'],
]

/**
 * What Observer adds and a button to link it; nothing once it's linked. `compact`: just the list,
 * for the account page, where the link form follows right below.
 */
export function ObserverPromo({ compact, className = '' }: { compact?: boolean; className?: string }) {
  const status = useObserverStatus()
  const t = useT()
  if (status === 'loading' || status === 'linked') return null
  if (compact) {
    return (
      <ul className="obs-promo-list obs-promo-compact">
        {BENEFITS.map(([title, text]) => (
          <li key={title}>
            <b>{t(title)}</b>
            <span>{t(text)}</span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <section className={`card card-pad obs-promo ${className}`} aria-labelledby="home-observer">
      <div className="obs-promo-head">
        <div className="grow">
          <span className="eyebrow">{t('promo.eyebrow')}</span>
          <h2 id="home-observer" className="section-title">
            {status === 'expired' ? t('acct.tobsReconnect') : t('promo.title')}
          </h2>
          <p className="muted small">
            {t('promo.text')}
          </p>
        </div>
        <Link to={OBSERVER_PATH} className="btn btn-primary">
          {status === 'expired' ? t('promo.reconnect') : t('promo.connect')} <IconArrowRight />
        </Link>
      </div>
      <ul className="obs-promo-list">
        {BENEFITS.map(([title, text]) => (
          <li key={title}>
            <b>{t(title)}</b>
            <span>{t(text)}</span>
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
  const t = useT()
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
        <Link to={OBSERVER_PATH}>{status === 'expired' ? t('promo.reconnectObs') : t('promo.connect')}</Link>
      </span>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={dismiss} aria-label={t('promo.hideTip')} title={t('promo.hideTip')}>
        <IconX />
      </button>
    </div>
  )
}
