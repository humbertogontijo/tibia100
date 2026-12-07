/**
 * Tibia Observer: link a Tibia account and let Tibia100 watch the worlds your characters play on
 * (mini world changes, raids, events). The full rule editor, alert filters and accounts sit behind
 * "Advanced". Rendered by the site's account page and by the extension's own popup/page. All
 * Observer traffic goes through `send`: the site's in-page engine (./engine) or the extension's
 * background script, whichever keeps the session token.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  DESKTOP_CATEGORIES,
  EVENT_FIELDS,
  FORUM_FIELDS,
  NEWS_FIELDS,
  NOTIFICATION_SETTINGS,
  OBSERVER_WEBSITE_CONNECT_URL,
  RAID_FIELDS,
  TRAINING_FIELDS,
  VOCATIONS,
  desktopItems,
  getResource,
  isManagedWorld,
  newBazaarRule,
  newMwcRule,
  newRaidRule,
  newTrainingRule,
  normalizeUserSettings,
  ruleLimits,
  ruleNameProblem,
  type Area,
  type BridgeSend,
  type CharacterData,
  type DesktopCategory,
  type DesktopPrefs,
  type DynamicClientSettings,
  type ExtensionUpdate,
  type ExploredAreaData,
  type MiniWorldChange,
  type NotificationSettings,
  type ObserverState,
  type UserSettings,
  type WatchStatus,
  type WorldData,
  type WorldTypeId,
} from '@tibia100/tibia-observer'
import { IconAlert, IconCheck, IconDownload, IconExternal, IconPlus, IconTrash } from '../components/icons'
import './observer.css'
import { labels, locale, t, tr, useLang, type MessageKey } from '../i18n'

export type ObserverSurface = 'site' | 'extension' | 'popup'

/** Subscribe to "the extension's Observer data changed" (new poll result, synced rules…); returns an unsubscribe. */
export type ListenForChanges = (fn: () => void) => () => void

const Listen = createContext<ListenForChanges | undefined>(undefined)

/** Re-run `fn` whenever the extension's data changes. */
function useOnChange(fn: () => void) {
  const listen = useContext(Listen)
  useEffect(() => listen?.(fn), [listen, fn])
}

type Props = {
  send: BridgeSend
  surface: ObserverSurface
  /** Extension pages only: ask the browser for access to observer.tibia.com / www.tibia.com. */
  requestHostAccess?: () => Promise<boolean>
  /** How this surface hears about changes: the content script's event on the site, storage events in the extension. */
  listen?: ListenForChanges
  /** Popup only: open the full-size page. */
  openFullPage?: () => void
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
const SETTING_LABEL: Record<NotificationSettings, string> = labels({
  none: 'obs.setOff',
  appNotifications: 'obs.setApp',
  appAndPushNotifications: 'obs.setPush',
})
/** Labels for the Observer rule fields (news, forum, events, raids, training), by field key. */
const fieldLabel = (k: string) => t(`obsField.${k}` as MessageKey)
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const titleCase = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())

function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const run = useCallback(load, deps)
  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    run().then(
      (d) => {
        setData(d)
        setLoading(false)
      },
      (e: unknown) => {
        setError(message(e))
        setLoading(false)
      },
    )
  }, [run])
  useEffect(reload, [reload])
  return { data, error, loading, reload }
}

function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <div className="banner banner-danger" role="alert">
      <IconAlert />
      <span>{error}</span>
    </div>
  )
}

export function ObserverApp({ send, surface, listen, requestHostAccess, openFullPage }: Props) {
  const [state, setState] = useState<ObserverState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('home')
  useLang() // the views below read `t` directly

  const refreshState = useCallback(() => send({ type: 'state' }).then(setState, (e: unknown) => setError(message(e))), [send])
  useEffect(() => void refreshState(), [refreshState])
  // A sync finished, a poll found something new, another tab changed a setting.
  useEffect(() => listen?.(() => void refreshState()), [listen, refreshState])

  if (!state) {
    return error ? <ErrorBanner error={error} /> : <p className="muted">{surface === 'site' ? t('obs.loading') : t('obs.connectingExt')}</p>
  }

  const shell = (children: ReactNode) => (
    <Listen.Provider value={listen}>
    <div className={`obs obs-${surface} stack gap-16`}>
      {surface === 'popup' && (
        <div className="row gap-8 obs-popup-head">
          <b className="grow">Tibia Observer</b>
          {openFullPage && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={openFullPage}>
              {t('obs.openFull')} <IconExternal />
            </button>
          )}
        </div>
      )}
      {state.update && <UpdateBanner send={send} update={state.update} current={state.version} surface={surface} />}
      {children}
    </div>
    </Listen.Provider>
  )

  if (!state.hostAccess.observer || !state.hostAccess.tibia) {
    return shell(<HostAccess state={state} requestHostAccess={requestHostAccess} onDone={refreshState} />)
  }
  if (!state.linked || state.expired) {
    return shell(<LinkCard send={send} surface={surface} expired={state.expired} onLinked={setState} />)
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

// ---- extension update ----------------------------------------------------------------------

const isFirefox = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent)

function UpdateBanner({ send, update, current, surface }: { send: BridgeSend; update: ExtensionUpdate; current: string; surface: ObserverSurface }) {
  const [step, setStep] = useState<'idle' | 'downloaded' | 'reloading'>('idle')
  const [error, setError] = useState<string | null>(null)
  const firefoxSigned = isFirefox && !!update.xpiUrl
  const download = (firefoxSigned ? update.xpiUrl : update.zipUrl) ?? update.url
  const reload = () => {
    setStep('reloading')
    send({ type: 'reloadExtension' }).then(
      // The site's bridge dies with the old extension; reload the page to reconnect.
      () => {
        if (surface === 'site') window.setTimeout(() => location.reload(), 1500)
      },
      (e: unknown) => setError(message(e)),
    )
  }
  return (
    <div className="banner banner-accent obs-update">
      <IconDownload />
      <div className="stack gap-8 grow">
        <span>
          <b>{t('obs.updateOut', { v: update.version })}</b> <span className="muted">{t('obs.youHave', { v: current })}</span>{' '}
          <a href={update.url} target="_blank" rel="noreferrer">
            {t('obs.whatsNew')}
          </a>
        </span>
        {step === 'idle' && (
          <a className="btn btn-sm btn-primary" style={{ alignSelf: 'flex-start' }} href={download} target="_blank" rel="noreferrer" onClick={() => setStep('downloaded')}>
            <IconDownload /> {t('obs.update')}
          </a>
        )}
        {step === 'downloaded' &&
          (firefoxSigned ? (
            <span className="small">{t('obs.firefox')}</span>
          ) : (
            <div className="stack gap-8">
              <span className="small">{t('obs.unzip')}</span>
              <button type="button" className="btn btn-sm btn-primary" style={{ alignSelf: 'flex-start' }} onClick={reload}>
                {t('obs.reloadExt')}
              </button>
              <span className="field-hint">
                {tr('obs.extBack', { url: <code>chrome://extensions</code> })}
              </span>
            </div>
          ))}
        {step === 'reloading' && <span className="small">{t('obs.reloading')}</span>}
        {error && <span className="small">{error}</span>}
      </div>
    </div>
  )
}

// ---- setup ---------------------------------------------------------------------------------

function HostAccess({
  state,
  requestHostAccess,
  onDone,
}: {
  state: ObserverState
  requestHostAccess?: () => Promise<boolean>
  onDone: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  return (
    <section className="card card-pad stack gap-12">
      <h2 className="section-title">{t('obs.allowTitle')}</h2>
      <p className="muted">
        {tr(state.hostAccess.tibia ? 'obs.allowText' : 'obs.allowTextBoth', { host: <b>observer.tibia.com</b> })}
      </p>
      {requestHostAccess ? (
        <button
          type="button"
          className="btn btn-primary"
          style={{ alignSelf: 'flex-start' }}
          onClick={() =>
            requestHostAccess().then(
              (ok) => (ok ? onDone() : setError(t('obs.notGranted'))),
              (e: unknown) => setError(message(e)),
            )
          }
        >
          {t('obs.allow')}
        </button>
      ) : (
        <p className="field-hint">{t('obs.allowHint')}</p>
      )}
      <ErrorBanner error={error} />
    </section>
  )
}

function LinkCard({ send, surface, expired, onLinked }: { send: BridgeSend; surface: ObserverSurface; expired: boolean; onLinked: (s: ObserverState) => void }) {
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
        {surface === 'site'
          ? t('obs.privacySite')
          : t('obs.privacyExt')}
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
      <Notifications
        send={send}
        only={WATCHED}
        title={t('obs.rightNow')}
        hint={t('obs.rightNowHint')}
        empty={t('obs.rightNowEmpty')}
      />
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
          {state.version === 'site'
            ? t('obs.desktopSite')
            : t('obs.desktopExt')}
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
  const skipped = new Set([...watch.skipped.mwc, ...watch.skipped.raid])
  return (
    <section className="card card-pad stack gap-12">
      <div className="row gap-8">
        <div className="grow">
          <h2 className="section-title">{t('obs.tabHome')}</h2>
          <p className="muted small">{t('obs.watchingText')}</p>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onSync} disabled={busy}>
          {busy ? t('obs.syncing') : t('obs.syncNow')}
        </button>
      </div>
      {watch.worlds.length === 0 && (
        <p className="muted">{watch.syncedAt ? t('obs.noWorlds') : t('obs.notSynced')}</p>
      )}
      {watch.worlds.length > 0 && (
        <ul className="obs-list">
          {watch.worlds.map((w) => (
            <li key={w.world} className="obs-row">
              <div className="grow" style={{ minWidth: 0 }}>
                <b>{w.world}</b>
                <div className="muted small">{w.characters.join(', ')}</div>
              </div>
              <div className="chips obs-flags">
                {watch.mwc.includes(w.world) && (
                  <span className="chip" aria-pressed>
                    {t('world.mwc')}
                  </span>
                )}
                {watch.raid.includes(w.world) && (
                  <span className="chip" aria-pressed>
                    {t('world.raids')}
                  </span>
                )}
                {skipped.has(w.world) && <span className="chip obs-dim">{t('obs.noSlot')}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {skipped.size > 0 && (
        <p className="field-hint">
          {t('obs.slotsHint')}
        </p>
      )}
      <p className="field-hint">
        {t('obs.lastSynced', { date: fmt(watch.syncedAt) })}
        {watch.error ? ` · ${t('obs.failed', { error: watch.error })}` : ''}
      </p>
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

// ---- rules ---------------------------------------------------------------------------------

type Refs = {
  worlds: WorldData[]
  mwc: MiniWorldChange[]
  areas: Area[]
  explored: ExploredAreaData[]
  characters: CharacterData[]
  invalid: Set<string>
}

async function loadRefs(send: BridgeSend): Promise<Refs> {
  const settled = await Promise.allSettled([
    getResource(send, 'worlds'),
    getResource(send, 'mwcCatalog'),
    getResource(send, 'areas'),
    getResource(send, 'exploredAreas'),
    getResource(send, 'characters'),
    getResource(send, 'invalidRuleGuids'),
  ])
  const v = <T,>(i: number, fallback: T): T => (settled[i]!.status === 'fulfilled' ? ((settled[i] as PromiseFulfilledResult<T>).value ?? fallback) : fallback)
  return {
    worlds: [...v<WorldData[]>(0, [])].sort((a, b) => a.name.localeCompare(b.name)),
    mwc: [...v<MiniWorldChange[]>(1, [])].sort((a, b) => a.name.localeCompare(b.name)),
    areas: [...v<Area[]>(2, [])].sort((a, b) => a.name.localeCompare(b.name)),
    explored: v<ExploredAreaData[]>(3, []),
    characters: v<CharacterData[]>(4, []),
    invalid: new Set(v<string[]>(5, [])),
  }
}

type Draft = UserSettings
type SetDraft = (fn: (d: Draft) => Draft) => void

function Rules({ send, state, onSaved }: { send: BridgeSend; state: ObserverState; onSaved: (s: ObserverState) => void }) {
  const saved = useMemo(() => normalizeUserSettings(state.settings), [state.settings])
  const [draft, setDraftState] = useState<Draft>(saved)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const refs = useLoad(() => loadRefs(send), [send])
  useEffect(() => setDraftState(saved), [saved])

  const setDraft: SetDraft = (fn) => {
    setOk(false)
    setDraftState(fn)
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const limits = state.limits
  const problems = [
    ...draft.miniWorldChangeNotificationRules.map((r) => ruleNameProblem(r.ruleName, limits)),
    ...draft.raidNotificationRules.map((r) => ruleNameProblem(r.ruleName, limits)),
    ...draft.characterBazaarNotificationRules.map((r) => ruleNameProblem(r.ruleName, limits)),
  ].filter(Boolean)

  const save = () => {
    setBusy(true)
    setError(null)
    send({ type: 'saveSettings', settings: draft }).then(
      (s) => {
        onSaved(s)
        setBusy(false)
        setOk(true)
      },
      (e: unknown) => {
        setError(message(e))
        setBusy(false)
      },
    )
  }

  const r = refs.data
  return (
    <div className="stack gap-16">
      {refs.error && <ErrorBanner error={refs.error} />}
      {r && r.invalid.size > 0 && (
        <div className="banner">
          <IconAlert />
          <span>{t('obs.invalidRules', { n: r.invalid.size })}</span>
        </div>
      )}
      {!r && refs.loading && <p className="muted">{t('obs.loadingRefs')}</p>}
      {r && (
        <>
          <MwcRules draft={draft} setDraft={setDraft} refs={r} limits={limits} watch={state.watch} />
          <RaidRules draft={draft} setDraft={setDraft} refs={r} limits={limits} watch={state.watch} />
          <BazaarRules draft={draft} setDraft={setDraft} refs={r} limits={limits} />
          <TrainingRules draft={draft} setDraft={setDraft} refs={r} limits={limits} />
          <HouseRules draft={draft} setDraft={setDraft} refs={r} limits={limits} />
          <GlobalRules draft={draft} setDraft={setDraft} />
        </>
      )}
      <div className={`obs-savebar${dirty ? ' dirty' : ''}`}>
        <span className="grow muted small">
          {problems.length ? problems[0] : dirty ? t('obs.unsaved') : ok ? t('obs.savedObs') : t('obs.storedOn')}
        </span>
        <button type="button" className="btn btn-sm btn-ghost" disabled={!dirty || busy} onClick={() => setDraftState(saved)}>
          {t('obs.discard')}
        </button>
        <button type="button" className="btn btn-sm btn-primary" disabled={!dirty || busy || problems.length > 0} onClick={save}>
          {busy ? (
            t('obs.saving')
          ) : ok && !dirty ? (
            <>
              <IconCheck /> {t('obs.saved')}
            </>
          ) : (
            t('common.save')
          )}
        </button>
      </div>
      <ErrorBanner error={error} />
    </div>
  )
}

type SectionProps = { draft: Draft; setDraft: SetDraft; refs: Refs; limits: DynamicClientSettings | null; watch?: WatchStatus }

function Section({
  title,
  count,
  max,
  hint,
  onAdd,
  addLabel,
  children,
}: {
  title: string
  count: number
  max?: number
  hint?: ReactNode
  onAdd?: () => void
  addLabel?: string
  children: ReactNode
}) {
  return (
    <details className="card obs-section" open={count > 0}>
      <summary>
        <span className="grow">
          <b>{title}</b>{' '}
          <span className="muted small">
            {count}
            {max != null ? ` ${t('obs.ofMax', { n: max })}` : ''}
          </span>
        </span>
      </summary>
      <div className="stack gap-12 obs-section-body">
        {hint && <p className="field-hint">{hint}</p>}
        {children}
        {onAdd && (
          <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onAdd} disabled={max != null && count >= max}>
            <IconPlus /> {addLabel ?? t('obs.addRule')}
          </button>
        )}
      </div>
    </details>
  )
}

function SettingSelect({
  label,
  value,
  onChange,
  required,
}: {
  label: string
  value: NotificationSettings | undefined
  onChange: (v: NotificationSettings) => void
  /** Tibia100 relies on it: "Off" isn't offered. */
  required?: boolean
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="select" value={value ?? 'none'} onChange={(e) => onChange(e.target.value as NotificationSettings)}>
        {NOTIFICATION_SETTINGS.filter((s) => !required || s !== 'none' || value === 'none').map((s) => (
          <option key={s} value={s}>
            {SETTING_LABEL[s]}
          </option>
        ))}
      </select>
    </label>
  )
}

function WorldSelect({
  value,
  worlds,
  onChange,
  disabled,
}: {
  value: string | undefined
  worlds: WorldData[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const names = worlds.map((w) => w.name)
  if (value && !names.includes(value)) names.unshift(value)
  return (
    <label className="field">
      <span className="field-label">{t('char.world')}</span>
      <select className="select" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

function RuleCard({
  name,
  onName,
  invalid,
  limits,
  onRemove,
  managed,
  children,
}: {
  name: string | undefined
  onName?: (v: string) => void
  invalid?: boolean
  limits: DynamicClientSettings | null
  onRemove: () => void
  /** Tibia100 keeps this rule: it can't be removed and only its name and push setting are editable. */
  managed?: boolean
  children: ReactNode
}) {
  const problem = onName ? ruleNameProblem(name, limits) : null
  return (
    <div className={`obs-rule stack gap-12${invalid ? ' invalid' : ''}`}>
      <div className="row gap-8">
        {onName ? (
          <label className="field grow">
            <span className="field-label">{t('obs.ruleName')}</span>
            <input className="input" value={name ?? ''} onChange={(e) => onName(e.target.value)} aria-invalid={!!problem} />
          </label>
        ) : (
          <b className="grow">{name}</b>
        )}
        {managed ? (
          <span className="chip" style={{ alignSelf: 'flex-end' }} title={t('obs.managedTitle')}>
            {t('obs.managed')}
          </span>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={onRemove} aria-label={t('obs.removeRule')} style={{ alignSelf: 'flex-end' }}>
            <IconTrash />
          </button>
        )}
      </div>
      {problem && <p className="field-hint obs-problem">{problem}</p>}
      {invalid && <p className="field-hint obs-problem">{t('obs.invalid')}</p>}
      {children}
    </div>
  )
}

function ChipToggles<T extends string | number>({
  items,
  selected,
  onChange,
  dim,
  disabled,
}: {
  items: { id: T; label: string }[]
  selected: readonly T[]
  onChange: (next: T[]) => void
  dim?: (id: T) => boolean
  disabled?: boolean
}) {
  const set = new Set(selected)
  return (
    <div className="chips">
      {items.map((it) => (
        <button
          key={String(it.id)}
          type="button"
          className={`chip${dim?.(it.id) ? ' obs-dim' : ''}`}
          aria-pressed={set.has(it.id)}
          disabled={disabled}
          onClick={() => onChange(set.has(it.id) ? selected.filter((x) => x !== it.id) : [...selected, it.id])}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

function replaceAt<T>(list: T[], i: number, patch: Partial<T>): T[] {
  return list.map((x, j) => (j === i ? { ...x, ...patch } : x))
}

function MwcRules({ draft, setDraft, refs, limits, watch }: SectionProps) {
  const rules = draft.miniWorldChangeNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) => setDraft((d) => ({ ...d, miniWorldChangeNotificationRules: fn(d.miniWorldChangeNotificationRules) }))
  const allIds = refs.mwc.map((m) => m.id)
  return (
    <Section
      title={t('world.mwc')}
      count={rules.length}
      max={ruleLimits(limits).mwc}
      hint={t('obs.mwcHint')}
      onAdd={() => set((l) => [...l, newMwcRule(refs.worlds[0]?.name ?? '', allIds)])}
    >
      {rules.map((rule, i) => {
        const managed = isManagedWorld(watch, 'mwc', rule.world)
        return (
          <RuleCard
            key={rule.ruleId}
            name={rule.ruleName}
            onName={(ruleName) => set((l) => replaceAt(l, i, { ruleName }))}
            invalid={refs.invalid.has(rule.ruleId)}
            limits={limits}
            managed={managed}
            onRemove={() => set((l) => l.filter((_, j) => j !== i))}
          >
            <div className="obs-grid">
              <WorldSelect value={rule.world} worlds={refs.worlds} disabled={managed} onChange={(world) => set((l) => replaceAt(l, i, { world }))} />
              <SettingSelect
                label={t('obs.notify')}
                value={rule.notifications}
                required={managed}
                onChange={(notifications) => set((l) => replaceAt(l, i, { notifications }))}
              />
              <label className="toggle" style={{ alignSelf: 'flex-end' }}>
                <input
                  type="checkbox"
                  checked={rule.isEnabled}
                  disabled={managed}
                  onChange={(e) => set((l) => replaceAt(l, i, { isEnabled: e.target.checked }))}
                />
                <span>{t('obs.enabled')}</span>
              </label>
            </div>
            <div className="row gap-8">
              <span className="field-label grow">
                {t('obs.changes')}{' '}
                <span className="muted">{t('obs.nOfM', { n: rule.miniworldChanges.length, m: allIds.length })}</span>
              </span>
              {!managed && (
                <>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { miniworldChanges: allIds }))}>
                    {t('filter.all')}
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { miniworldChanges: [] }))}>
                    {t('obs.none')}
                  </button>
                </>
              )}
            </div>
            <ChipToggles
              items={refs.mwc.map((m) => ({ id: m.id, label: m.name }))}
              selected={rule.miniworldChanges}
              disabled={managed}
              onChange={(miniworldChanges) => set((l) => replaceAt(l, i, { miniworldChanges }))}
            />
          </RuleCard>
        )
      })}
    </Section>
  )
}

function RaidRules({ draft, setDraft, refs, limits, watch }: SectionProps) {
  const rules = draft.raidNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) => setDraft((d) => ({ ...d, raidNotificationRules: fn(d.raidNotificationRules) }))
  const exploredFor = (world: string | undefined) =>
    new Set(refs.explored.find((e) => e.world.toLowerCase() === (world ?? '').toLowerCase())?.exploredAreas.map((a) => a.areaId) ?? [])
  return (
    <Section
      title={t('world.raids')}
      count={rules.length}
      max={ruleLimits(limits).raid}
      hint={t('obs.raidHint')}
      onAdd={() => {
        const world = refs.worlds[0]?.name ?? ''
        set((l) => [...l, newRaidRule(world, [...exploredFor(world)])])
      }}
    >
      {rules.map((rule, i) => {
        const explored = exploredFor(rule.world)
        const managed = isManagedWorld(watch, 'raid', rule.world)
        return (
          <RuleCard
            key={rule.ruleId ?? i}
            name={rule.ruleName}
            onName={(ruleName) => set((l) => replaceAt(l, i, { ruleName }))}
            invalid={!!rule.ruleId && refs.invalid.has(rule.ruleId)}
            limits={limits}
            managed={managed}
            onRemove={() => set((l) => l.filter((_, j) => j !== i))}
          >
            <div className="obs-grid">
              <WorldSelect value={rule.world} worlds={refs.worlds} disabled={managed} onChange={(world) => set((l) => replaceAt(l, i, { world }))} />
              {RAID_FIELDS.map(([k]) => (
                <SettingSelect key={k} label={fieldLabel(k)} value={rule[k]} required={managed} onChange={(v) => set((l) => replaceAt(l, i, { [k]: v }))} />
              ))}
            </div>
            <div className="row gap-8">
              <span className="field-label grow">
                {t('obs.regions')}{' '}
                <span className="muted">{t('obs.regionsCount', { picked: rule.regionIds?.length ?? 0, explored: explored.size })}</span>
              </span>
              {!managed && (
                <>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { regionIds: [...explored] }))}>
                    {t('obs.allExplored')}
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { regionIds: [] }))}>
                    {t('obs.none')}
                  </button>
                </>
              )}
            </div>
            <ChipToggles
              items={refs.areas.map((a) => ({ id: a.areaId, label: a.name }))}
              selected={rule.regionIds ?? []}
              dim={(id) => !explored.has(id)}
              disabled={managed}
              onChange={(regionIds) => set((l) => replaceAt(l, i, { regionIds }))}
            />
          </RuleCard>
        )
      })}
    </Section>
  )
}

const WORLD_TYPES: { id: WorldTypeId; label: string }[] = [
  { id: 'openPvP', label: 'Open PvP' },
  { id: 'optionalPvP', label: 'Optional PvP' },
  { id: 'hardcorePvP', label: 'Hardcore PvP' },
  { id: 'retroOpenPvP', label: 'Retro Open PvP' },
  { id: 'retroHardcorePvP', label: 'Retro Hardcore PvP' },
]

function BazaarRules({ draft, setDraft, refs, limits }: SectionProps) {
  const rules = draft.characterBazaarNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) =>
    setDraft((d) => ({ ...d, characterBazaarNotificationRules: fn(d.characterBazaarNotificationRules) }))
  return (
    <Section
      title={t('obs.catBazaar')}
      count={rules.length}
      max={ruleLimits(limits).bazaar}
      hint={t('obs.bazaarHint')}
      onAdd={() => set((l) => [...l, newBazaarRule()])}
    >
      {rules.map((rule, i) => (
        <RuleCard
          key={rule.ruleId ?? i}
          name={rule.ruleName}
          onName={(ruleName) => set((l) => replaceAt(l, i, { ruleName }))}
          invalid={!!rule.ruleId && refs.invalid.has(rule.ruleId)}
          limits={limits}
          onRemove={() => set((l) => l.filter((_, j) => j !== i))}
        >
          <div className="obs-grid">
            <SettingSelect
              label={t('obs.auctionStarted')}
              value={rule.characterAuctionStarted}
              onChange={(characterAuctionStarted) => set((l) => replaceAt(l, i, { characterAuctionStarted }))}
            />
            <label className="field">
              <span className="field-label">{t('obs.maxLevel')}</span>
              <input
                className="input num"
                type="number"
                min={1}
                value={rule.maxLevel ?? ''}
                placeholder={t('filter.any')}
                onChange={(e) => set((l) => replaceAt(l, i, { maxLevel: e.target.value ? Number(e.target.value) : undefined }))}
              />
            </label>
            <label className="field">
              <span className="field-label">{t('obs.addWorld')}</span>
              <select
                className="select"
                value=""
                onChange={(e) => {
                  const w = e.target.value
                  if (w) set((l) => replaceAt(l, i, { worlds: [...new Set([...(rule.worlds ?? []), w])] }))
                }}
              >
                <option value="">{t('obs.anyWorld')}</option>
                {refs.worlds
                  .filter((w) => !rule.worlds?.includes(w.name))
                  .map((w) => (
                    <option key={w.name} value={w.name}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {(rule.worlds?.length ?? 0) > 0 && (
            <div className="chips">
              {rule.worlds!.map((w) => (
                <button
                  key={w}
                  type="button"
                  className="chip"
                  aria-pressed
                  title={t('obs.remove')}
                  onClick={() => set((l) => replaceAt(l, i, { worlds: rule.worlds!.filter((x) => x !== w) }))}
                >
                  {w} ×
                </button>
              ))}
            </div>
          )}
          <span className="field-label">{t('obs.vocations')}</span>
          <ChipToggles
            items={VOCATIONS.map((v) => ({ id: v, label: titleCase(v) }))}
            selected={(rule.vocations ?? []) as string[]}
            onChange={(vocations) => set((l) => replaceAt(l, i, { vocations: vocations as typeof rule.vocations }))}
          />
          <span className="field-label">{t('obs.worldTypes')}</span>
          <ChipToggles items={WORLD_TYPES} selected={rule.worldTypes ?? []} onChange={(worldTypes) => set((l) => replaceAt(l, i, { worldTypes }))} />
          <div className="row gap-16 wrap">
            {(
              [
                ['battlEyeProtected', 'obs.beGreen'],
                ['battlEyeInitiallyActive', 'obs.beYellow'],
                ['notProtected', 'obs.beNone'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="toggle">
                <input type="checkbox" checked={rule[k] ?? false} onChange={(e) => set((l) => replaceAt(l, i, { [k]: e.target.checked }))} />
                <span>{t(label)}</span>
              </label>
            ))}
          </div>
        </RuleCard>
      ))}
    </Section>
  )
}

function TrainingRules({ draft, setDraft, refs, limits }: SectionProps) {
  const rules = draft.offlineTrainingNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) =>
    setDraft((d) => ({ ...d, offlineTrainingNotificationRules: fn(d.offlineTrainingNotificationRules) }))
  const max = ruleLimits(limits).training
  const ruled = new Set(rules.map((r) => String(r.characterId)))
  const free = refs.characters.filter((c) => !ruled.has(String(c.characterId)))
  return (
    <Section title={t('obs.training')} count={rules.length} max={max} hint={t('obs.trainingHint')}>
      {rules.map((rule, i) => (
        <RuleCard key={String(rule.characterId ?? i)} name={rule.characterName ?? t('obs.characterN', { id: String(rule.characterId) })} limits={limits} onRemove={() => set((l) => l.filter((_, j) => j !== i))}>
          <div className="obs-grid">
            {TRAINING_FIELDS.map(([k]) => (
              <SettingSelect key={k} label={fieldLabel(k)} value={rule[k]} onChange={(v) => set((l) => replaceAt(l, i, { [k]: v }))} />
            ))}
          </div>
        </RuleCard>
      ))}
      {free.length > 0 && rules.length < max && (
        <label className="field" style={{ maxWidth: 320 }}>
          <span className="field-label">{t('obs.addChar')}</span>
          <select
            className="select"
            value=""
            onChange={(e) => {
              const c = free.find((x) => String(x.characterId) === e.target.value)
              if (c) set((l) => [...l, newTrainingRule(c.characterId, c.name)])
            }}
          >
            <option value="">{t('add.choose')}</option>
            {free.map((c) => (
              <option key={c.characterId} value={c.characterId}>
                {c.name} ({c.world})
              </option>
            ))}
          </select>
        </label>
      )}
    </Section>
  )
}

function HouseRules({ draft, setDraft, refs, limits }: SectionProps) {
  const rules = draft.houseNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) => setDraft((d) => ({ ...d, houseNotificationRules: fn(d.houseNotificationRules) }))
  return (
    <Section
      title={t('obs.catHouses')}
      count={rules.length}
      max={ruleLimits(limits).house}
      hint={t('obs.houseHint')}
    >
      {rules.map((rule, i) => (
        <RuleCard
          key={rule.ruleId ?? i}
          name={`${rule.ruleName ?? t('obs.houseRule')}${rule.world ? ` · ${rule.world}` : ''}`}
          invalid={!!rule.ruleId && refs.invalid.has(rule.ruleId)}
          limits={limits}
          onRemove={() => set((l) => l.filter((_, j) => j !== i))}
        >
          <div className="obs-grid">
            <SettingSelect label={t('obs.newOwner')} value={rule.houseOwnerChanged} onChange={(houseOwnerChanged) => set((l) => replaceAt(l, i, { houseOwnerChanged }))} />
            <SettingSelect label={t('obs.auctioned')} value={rule.houseAuctioned} onChange={(houseAuctioned) => set((l) => replaceAt(l, i, { houseAuctioned }))} />
          </div>
        </RuleCard>
      ))}
    </Section>
  )
}

function GlobalRules({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const groups = [
    ['world.events', 'eventNotificationRule', EVENT_FIELDS],
    ['obs.catNews', 'newsNotificationRule', NEWS_FIELDS],
    ['obs.catForum', 'forumNotificationRule', FORUM_FIELDS],
  ] as const
  return (
    <>
      {groups.map(([title, key, fields]) => {
        const rule = draft[key] as unknown as Record<string, NotificationSettings>
        const on = fields.filter(([k]) => rule[k] && rule[k] !== 'none').length
        return (
          <details key={key} className="card obs-section">
            <summary>
              <span className="grow">
                <b>{t(title)}</b> <span className="muted small">{on ? t('obs.nOn', { n: on }) : t('obs.offLower')}</span>
              </span>
            </summary>
            <div className="obs-grid obs-section-body">
              {fields.map(([k]) => (
                <SettingSelect
                  key={k}
                  label={fieldLabel(k)}
                  value={rule[k]}
                  required={key === 'eventNotificationRule'}
                  onChange={(v) => setDraft((d) => ({ ...d, [key]: { ...(d[key] as object), [k]: v } }))}
                />
              ))}
            </div>
          </details>
        )
      })}
    </>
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
          {state.version === 'site'
            ? t('obs.alertsSite')
            : t('obs.alertsExt')}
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
