/**
 * Tibia Observer: link a Tibia account and let Tibia100 watch the worlds your characters play on
 * (mini world changes, raids, events). The full rule editor, alert filters and accounts sit behind
 * "Advanced". Rendered by the site's account page. All
 * Observer traffic goes through `send`, the site's in-page engine (./engine), which keeps the
 * session token.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  DESKTOP_CATEGORIES,
  OBSERVER_WEBSITE_CONNECT_URL,
  desktopItems,
  getResource,
  type BridgeSend,
  type CharacterData,
  type DesktopCategory,
  type DesktopPrefs,
  type ObserverState,
  type WatchStatus,
} from '@tibia100/tibia-observer'
import { IconAlert, IconCheck, IconExternal, IconPlus, IconRefresh } from '../components/icons'
import { Avatar } from '../components/CharacterBits'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters } from '../data/characters'
import './observer.css'
import { labels, locale, t, useLang } from '../i18n'
import { ChipToggles, ErrorBanner, message, titleCase, useLoad } from './observerUi'
import { Rules } from './ObserverRules'

/** Subscribe to "the Observer data changed" (new poll result, synced rules…); returns an unsubscribe. */
export type ListenForChanges = (fn: () => void) => () => void

const Listen = createContext<ListenForChanges | undefined>(undefined)

/** Re-run `fn` whenever the Observer data changes. */
function useOnChange(fn: () => void) {
  const listen = useContext(Listen)
  useEffect(() => listen?.(fn), [listen, fn])
}

type Props = {
  send: BridgeSend
  /** How the UI hears about changes made elsewhere (a poll, another tab). */
  listen?: ListenForChanges
}

const TABS = [
  ['home', 'obs.tabHome'],
  ['overview', 'obs.tabOverview'],
  ['notifications', 'obs.tabNotifications'],
  ['rules', 'obs.tabRules'],
  ['alerts', 'obs.tabAlerts'],
  ['accounts', 'obs.tabAccounts'],
] as const
type Tab = (typeof TABS)[number][0]

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '—'
const CATEGORY_LABEL: Record<DesktopCategory, string> = labels({
  raid: 'world.raids',
  miniWorldChange: 'world.mwc',
  bazaar: 'obs.catBazaar',
  offlineTraining: 'obs.training',
  house: 'obs.catHouses',
  event: 'world.events',
  forum: 'obs.catForum',
  news: 'obs.catNews',
})
export function ObserverApp({ send, listen }: Props) {
  const [state, setState] = useState<ObserverState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('home')
  useLang() // the views below read `t` directly

  const refreshState = useCallback(() => send({ type: 'state' }).then(setState, (e: unknown) => setError(message(e))), [send])
  useEffect(() => void refreshState(), [refreshState])
  // A sync finished, a poll found something new, another tab changed a setting.
  useEffect(() => listen?.(() => void refreshState()), [listen, refreshState])

  if (!state) {
    return error ? <ErrorBanner error={error} /> : <p className="muted">{t('obs.loading')}</p>
  }

  const shell = (children: ReactNode) => (
    <Listen.Provider value={listen}>
    <div className="obs obs-site stack gap-16">
      {children}
    </div>
    </Listen.Provider>
  )

  if (!state.linked || state.expired) {
    return shell(<LinkCard send={send} expired={state.expired} onLinked={setState} />)
  }

  const home = <Home send={send} state={state} onChange={setState} />
  if (!state.advanced) return shell(home)

  return shell(
    <>
      <div className="tabs" role="tablist" aria-label="Observer">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {t(label)}
          </button>
        ))}
      </div>
      {tab === 'home' && home}
      {tab === 'overview' && <Overview send={send} />}
      {tab === 'notifications' && <Notifications send={send} />}
      {tab === 'rules' && <Rules send={send} state={state} onSaved={setState} />}
      {tab === 'alerts' && <Alerts send={send} state={state} onChange={setState} />}
      {tab === 'accounts' && <Accounts send={send} state={state} onChange={setState} />}
    </>,
  )
}

// ---- setup ---------------------------------------------------------------------------------

function LinkCard({ send, expired, onLinked }: { send: BridgeSend; expired: boolean; onLinked: (s: ObserverState) => void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    setBusy(true)
    setError(null)
    send({ type: 'link', appToken: token }).then(onLinked, (e: unknown) => {
      setError(message(e))
      setBusy(false)
    })
  }
  return (
    <section className="card card-pad stack gap-16">
      <div>
        <h2 className="section-title">{expired ? t('obs.linkAgain') : t('obs.link')}</h2>
        <p className="muted small">
          {expired
            ? t('obs.expiredText')
            : t('obs.linkText')}
        </p>
      </div>
      <ol className="howto">
        <li>
          <div>
            <b>{t('obs.step1')}</b>
            <p>{t('obs.step1Text')}</p>
            <a className="btn btn-sm" style={{ marginTop: 8 }} href={OBSERVER_WEBSITE_CONNECT_URL} target="_blank" rel="noreferrer">
              {t('obs.openTibia')} <IconExternal />
            </a>
          </div>
        </li>
        <li>
          <form
            className="stack gap-8"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <b>{t('obs.step2')}</b>
            <div className="row gap-8">
              <input
                className="input obs-token"
                value={token}
                onChange={(e) => setToken(e.target.value.trim())}
                placeholder="ab12c"
                maxLength={5}
                autoComplete="off"
                spellCheck={false}
                aria-label={t('obs.appToken')}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || token.length !== 5}>
                {busy ? t('obs.linking') : t('obs.linkBtn')}
              </button>
            </div>
          </form>
        </li>
      </ol>
      <ErrorBanner error={error} />
      <p className="field-hint">
        {t('obs.privacySite')}
      </p>
    </section>
  )
}

// ---- home (the default view) ---------------------------------------------------------------

const WATCHED: DesktopCategory[] = ['miniWorldChange', 'raid', 'event']

function Home({ send, state, onChange }: { send: BridgeSend; state: ObserverState; onChange: (s: ObserverState) => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = (p: Promise<ObserverState | true>) => {
    setBusy(true)
    setError(null)
    p.then(
      (s) => {
        if (s !== true) onChange(s)
        setBusy(false)
      },
      (e: unknown) => {
        setError(message(e))
        setBusy(false)
      },
    )
  }
  const prefs = state.desktop
  const alertsOn = prefs.enabled && WATCHED.every((c) => prefs.categories[c])
  return (
    <div className="stack gap-16">
      <WatchCard watch={state.watch} busy={busy} onSync={() => run(send({ type: 'syncWatch' }))} />
      <section className="card card-pad stack gap-12">
        <label className="toggle">
          <input
            type="checkbox"
            checked={alertsOn}
            disabled={busy}
            onChange={(e) =>
              run(
                send({
                  type: 'setDesktop',
                  prefs: {
                    ...prefs,
                    enabled: e.target.checked,
                    categories: { ...prefs.categories, ...Object.fromEntries(WATCHED.map((c) => [c, true])) },
                  },
                }),
              )
            }
          />
          <span>{t('obs.desktopToggle')}</span>
        </label>
        <p className="field-hint">
          {t('obs.desktopSite')}
        </p>
        <div className="divider" />
        <label className="toggle">
          <input type="checkbox" checked={state.advanced} disabled={busy} onChange={(e) => run(send({ type: 'setAdvanced', advanced: e.target.checked }))} />
          <span>{t('obs.advanced')}</span>
        </label>
      </section>
      <ErrorBanner error={error} />
    </div>
  )
}

function WatchCard({ watch, busy, onSync }: { watch: WatchStatus; busy: boolean; onSync: () => void }) {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const byName = new Map(characters.map((c) => [c.name.trim().toLowerCase(), c]))
  const skipped = new Set([...watch.skipped.mwc, ...watch.skipped.raid])
  const lower = (list: string[]) => new Set(list.map((w) => w.toLowerCase()))
  const mwc = lower(watch.mwc)
  const raid = lower(watch.raid)
  const skippedMwc = lower(watch.skipped.mwc)
  const skippedRaid = lower(watch.skipped.raid)
  const covered = watch.worlds.filter((w) => mwc.has(w.world.toLowerCase()) && raid.has(w.world.toLowerCase())).length
  const status = (on: boolean, left: boolean, label: string) => (
    <span className={`obs-pill${on ? ' on' : left ? ' warn' : ''}`} title={left ? t('obs.noSlot') : undefined}>
      {on ? <IconCheck /> : left ? <IconAlert /> : null}
      {label}
    </span>
  )
  return (
    <section className="card obs-watch">
      <header className="obs-watch-head">
        <div className="grow">
          <div className="row gap-8">
            <span className="live-dot" aria-hidden />
            <h2 className="section-title">{t('obs.tabHome')}</h2>
          </div>
          <p className="muted small">{t('obs.watchingText')}</p>
        </div>
        <button type="button" className="btn btn-sm" onClick={onSync} disabled={busy}>
          <IconRefresh /> {busy ? t('obs.syncing') : t('obs.syncNow')}
        </button>
      </header>

      {watch.worlds.length > 0 && (
        <div className="obs-stats">
          <div>
            <b>{watch.worlds.length}</b>
            <span>{t('obs.statWorlds')}</span>
          </div>
          <div>
            <b>{watch.worlds.reduce((n, w) => n + w.characters.length, 0)}</b>
            <span>{t('obs.statCharacters')}</span>
          </div>
          <div className={covered < watch.worlds.length ? 'warn' : 'ok'}>
            <b>
              {covered}/{watch.worlds.length}
            </b>
            <span>{t('obs.statCovered')}</span>
          </div>
        </div>
      )}

      {skipped.size > 0 && (
        <div className="banner banner-warn obs-watch-banner">
          <IconAlert />
          <span>{t('obs.slotsHint', { n: skipped.size })}</span>
        </div>
      )}

      {watch.worlds.length === 0 ? (
        <p className="muted obs-watch-empty">{watch.syncedAt ? t('obs.noWorlds') : t('obs.notSynced')}</p>
      ) : (
        <ul className="obs-worlds">
          {watch.worlds.map((w) => {
            const k = w.world.toLowerCase()
            return (
              <li key={w.world} className={`obs-world${skipped.has(w.world) ? ' warn' : ''}`}>
                <div className="obs-world-head">
                  <b>{w.world}</b>
                  {w.sources.includes('account') && (
                    <span className="obs-world-tag" title={t('obs.onAccountHint')}>
                      {t('obs.onAccount')}
                    </span>
                  )}
                </div>
                <ul className="obs-world-chars">
                  {w.characters.slice(0, 3).map((name) => {
                    const c = byName.get(name.trim().toLowerCase())
                    return (
                      <li key={name}>
                        {c ? <Avatar catalog={catalog} character={c} small /> : <span className="avatar avatar-sm" />}
                        <span className="small">{name}</span>
                      </li>
                    )
                  })}
                  {w.characters.length > 3 && (
                    <li className="obs-world-more" title={w.characters.slice(3).join(', ')}>
                      <span className="small">+{w.characters.length - 3}</span>
                    </li>
                  )}
                </ul>
                <div className="obs-world-status">
                  {status(mwc.has(k), skippedMwc.has(k), t('world.mwc'))}
                  {status(raid.has(k), skippedRaid.has(k), t('world.raids'))}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <footer className="obs-watch-foot field-hint">
        {t('obs.lastSynced', { date: fmt(watch.syncedAt) })}
        {watch.error && <span className="obs-problem"> · {t('obs.failed', { error: watch.error })}</span>}
      </footer>
    </section>
  )
}

// ---- overview ------------------------------------------------------------------------------

function Overview({ send }: { send: BridgeSend }) {
  const chars = useLoad(() => getResource(send, 'characters'), [send])
  const boosted = useLoad(() => getResource(send, 'boosted'), [send])
  return (
    <div className="stack gap-16">
      {boosted.data && (boosted.data.boostedCreature || boosted.data.boostedBoss) && (
        <section className="card card-pad row gap-24 wrap">
          {boosted.data.boostedCreature && (
            <div>
              <div className="field-label">{t('obs.boostedCreature')}</div>
              <div className="obs-big">{boosted.data.boostedCreature.name}</div>
            </div>
          )}
          {boosted.data.boostedBoss && (
            <div>
              <div className="field-label">{t('obs.boostedBoss')}</div>
              <div className="obs-big">{boosted.data.boostedBoss.name}</div>
            </div>
          )}
        </section>
      )}
      <section className="card card-pad stack gap-12">
        <div className="row gap-8">
          <h2 className="section-title grow">{t('account.characters')}</h2>
          <button type="button" className="btn btn-sm btn-ghost" onClick={chars.reload} disabled={chars.loading}>
            {t('obs.reload')}
          </button>
        </div>
        <ErrorBanner error={chars.error} />
        {chars.loading && !chars.data && <p className="muted">{t('details.loading')}</p>}
        {chars.data?.length === 0 && <p className="muted">{t('obs.noChars')}</p>}
        {chars.data && chars.data.length > 0 && (
          <ul className="obs-list">
            {[...chars.data]
              .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || b.level - a.level)
              .map((c) => (
                <CharacterRow key={c.characterId} c={c} />
              ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function CharacterRow({ c }: { c: CharacterData }) {
  const flags: [boolean, string][] = [
    [c.isOnline, t('obs.online')],
    [c.isOnlineTrainingActive, t('obs.training')],
    [c.isStaminaFull, t('obs.stamina')],
    [c.isDailyRewardCollected, t('obs.dailyTaken')],
  ]
  return (
    <li className="obs-row">
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row gap-8">
          {c.isOnline && <span className="live-dot" aria-label={t('obs.online')} />}
          <b>{c.name}</b>
        </div>
        <div className="muted small">
          {t('details.levelVoc', { level: c.level, vocation: titleCase(String(c.vocation)) })} · {c.world}
        </div>
      </div>
      <div className="chips obs-flags">
        {flags
          .filter(([on]) => on)
          .map(([, label]) => (
            <span key={label} className="chip" aria-pressed>
              {label}
            </span>
          ))}
        {!c.isDailyRewardCollected && <span className="chip">{t('obs.dailyOpen')}</span>}
      </div>
    </li>
  )
}

// ---- notifications -------------------------------------------------------------------------

function Notifications({
  send,
  only,
  title,
  hint,
  empty,
}: {
  send: BridgeSend
  only?: DesktopCategory[]
  title?: string
  hint?: string
  empty?: string
}) {
  // The background's latest poll result: no Observer call, and refreshed when a poll finds something new.
  const all = useLoad(() => send({ type: 'live' }), [send])
  useOnChange(all.reload)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const checkNow = () => {
    setChecking(true)
    setCheckError(null)
    send({ type: 'pollNow' })
      .then(
        (s) => setCheckError(s.lastPoll?.error ?? null),
        (e: unknown) => setCheckError(message(e)),
      )
      .finally(() => {
        setChecking(false)
        all.reload()
      })
  }
  const items = useMemo(() => desktopItems(all.data?.all).filter((i) => !only || only.includes(i.category)), [all.data, only])
  return (
    <section className="card card-pad stack gap-12">
      <div className="row gap-8">
        <div className="grow">
          <h2 className="section-title">{title ?? t('obs.activeTitle')}</h2>
          <p className="muted small">
            {hint ?? t('obs.activeHint')}
            {all.data?.at && <> {t('obs.checked', { date: fmt(all.data.at) })}</>}
          </p>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={checkNow} disabled={checking}>
          {checking ? t('obs.checking') : t('obs.checkNow')}
        </button>
      </div>
      <ErrorBanner error={all.error ?? checkError} />
      {all.loading && !all.data && <p className="muted">{t('details.loading')}</p>}
      {all.data && items.length === 0 && <p className="muted">{empty ?? t('obs.activeEmpty')}</p>}
      {(only ?? DESKTOP_CATEGORIES).map((cat) => {
        const list = items.filter((i) => i.category === cat)
        if (!list.length) return null
        return (
          <div key={cat} className="stack gap-8">
            <div className="field-label">
              {CATEGORY_LABEL[cat]} <span className="muted">{list.length}</span>
            </div>
            <ul className="obs-list">
              {list.map((i) => (
                <li key={i.key} className="obs-row">
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b>{i.title}</b>
                    {i.message && <div className="muted small">{i.message}</div>}
                  </div>
                  {i.url && (
                    <a className="btn btn-sm btn-ghost btn-icon" href={i.url} target="_blank" rel="noreferrer" aria-label={t('obs.openOnTibia')}>
                      <IconExternal />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}

// ---- desktop alerts ------------------------------------------------------------------------

function Alerts({ send, state, onChange }: { send: BridgeSend; state: ObserverState; onChange: (s: ObserverState) => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const prefs = state.desktop
  const run = (p: Promise<ObserverState | true>) => {
    setBusy(true)
    setError(null)
    p.then(
      (s) => {
        if (s !== true) onChange(s)
        setBusy(false)
      },
      (e: unknown) => {
        setError(message(e))
        setBusy(false)
      },
    )
  }
  const update = (patch: Partial<DesktopPrefs>) => run(send({ type: 'setDesktop', prefs: { ...prefs, ...patch } }))
  return (
    <section className="card card-pad stack gap-16">
      <div>
        <h2 className="section-title">{t('obs.tabAlerts')}</h2>
        <p className="muted small">
          {t('obs.alertsSite')}
        </p>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={prefs.enabled} disabled={busy} onChange={(e) => update({ enabled: e.target.checked })} />
        <span>{t('obs.showDesktop')}</span>
      </label>
      <label className="field" style={{ maxWidth: 220 }}>
        <span className="field-label">{t('obs.checkEvery')}</span>
        <select className="select" value={prefs.intervalMin} disabled={busy} onChange={(e) => update({ intervalMin: Number(e.target.value) })}>
          {[1, 2, 5, 10, 15].map((m) => (
            <option key={m} value={m}>
              {m === 1 ? t('obs.minute') : t('obs.minutes', { n: m })}
            </option>
          ))}
        </select>
      </label>
      <div className="stack gap-8">
        <span className="field-label">{t('obs.notifyAbout')}</span>
        <ChipToggles
          items={DESKTOP_CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABEL[c] }))}
          selected={DESKTOP_CATEGORIES.filter((c) => prefs.categories[c])}
          onChange={(on) => update({ categories: Object.fromEntries(DESKTOP_CATEGORIES.map((c) => [c, on.includes(c)])) as DesktopPrefs['categories'] })}
        />
        <p className="field-hint">{t('obs.filterHint')}</p>
      </div>
      <div className="row gap-8 wrap">
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(send({ type: 'testNotification' }))}>
          {t('obs.test')}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(send({ type: 'pollNow' }))}>
          {t('obs.checkNow')}
        </button>
      </div>
      <p className="field-hint">
        {t('obs.lastCheck', { date: fmt(state.lastPoll?.at) })}
        {state.lastPoll?.error ? ` · ${t('obs.failed', { error: state.lastPoll.error })}` : ''}
      </p>
      <ErrorBanner error={error} />
    </section>
  )
}

// ---- accounts ------------------------------------------------------------------------------

function Accounts({ send, state, onChange }: { send: BridgeSend; state: ObserverState; onChange: (s: ObserverState) => void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (p: Promise<ObserverState>, after?: () => void) => {
    setBusy(true)
    setError(null)
    p.then(
      (s) => {
        onChange(s)
        setBusy(false)
        after?.()
      },
      (e: unknown) => {
        setError(message(e))
        setBusy(false)
      },
    )
  }
  return (
    <section className="card card-pad stack gap-16">
      <div className="row gap-8">
        <h2 className="section-title grow">{t('obs.linkedAccounts')}</h2>
        <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(send({ type: 'refresh' }))}>
          {t('obs.refresh')}
        </button>
      </div>
      <ul className="obs-list">
        {state.accounts.map((a) => (
          <li key={a.loginDisplayValue} className="obs-row">
            <div className="grow">
              <b>{a.loginDisplayValue}</b>
              <div className="muted small">
                {a.accountTitle ? `${a.accountTitle} · ` : ''}
                {t('obs.accountLine', { n: a.numCharacters, date: fmt(a.creationDate) })}
              </div>
            </div>
          </li>
        ))}
        {state.accounts.length === 0 && <li className="muted">{t('obs.noAccounts')}</li>}
      </ul>
      <p className="field-hint">
        {t('obs.linkedAt', { linked: fmt(state.linkedAt), renewed: fmt(state.refreshedAt) })}
      </p>
      <form
        className="stack gap-8"
        onSubmit={(e) => {
          e.preventDefault()
          run(send({ type: 'addAccount', appToken: token }), () => setToken(''))
        }}
      >
        <span className="field-label">{t('obs.linkAnother')}</span>
        <div className="row gap-8">
          <input
            className="input obs-token"
            value={token}
            onChange={(e) => setToken(e.target.value.trim())}
            placeholder={t('obs.appToken')}
            maxLength={5}
            autoComplete="off"
            aria-label={t('obs.tokenOther')}
          />
          <button type="submit" className="btn btn-sm" disabled={busy || token.length !== 5}>
            <IconPlus /> {t('imp.add')}
          </button>
          <a className="btn btn-sm btn-ghost" href={OBSERVER_WEBSITE_CONNECT_URL} target="_blank" rel="noreferrer">
            {t('obs.getToken')} <IconExternal />
          </a>
        </div>
      </form>
      <div className="divider" />
      <div className="row gap-8 wrap">
        <span className="grow muted small">{t('obs.unlinkHint')}</span>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={busy}
          onClick={() => {
            if (confirm(t('obs.unlinkConfirm'))) run(send({ type: 'unlink' }))
          }}
        >
          {t('obs.unlink')}
        </button>
      </div>
      <ErrorBanner error={error} />
    </section>
  )
}
