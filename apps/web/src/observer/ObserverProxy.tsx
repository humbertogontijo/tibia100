/**
 * What the player is told about the proxy Observer calls go through: what it does with them, which
 * code it runs right now (asked of the proxy itself, linked to that commit and its public deploy
 * run), and how to use a copy of their own instead.
 */
import { useEffect, useState } from 'react'
import { OBSERVER_REPOSITORY, type BridgeSend, type ObserverState, type ProxyVersion } from '@tibia100/tibia-observer'
import { IconExternal } from '../components/icons'
import { t, tr } from '../i18n'
import { ErrorBanner, message } from './observerUi'
import { fetchProxyVersion, normalizeProxyUrl } from './proxy'

const HOW_TO = `${OBSERVER_REPOSITORY}/tree/main/apps/proxy#run-your-own`

/** What the proxy at `url` answered: its version, `null` for something else there, `false` for no answer. */
type Check = { url: string; version: ProxyVersion | null | false }

const outside = { target: '_blank', rel: 'noreferrer' } as const

function Running({ url, check }: { url: string; check: Check | null }) {
  const host = <b>{new URL(url).host}</b>
  if (check?.url !== url) return <>{tr('obs.proxyChecking', { host })}</>
  const v = check.version
  if (v === false) return <>{tr('obs.proxyUnreachable', { host })}</>
  if (v === null) return <>{tr('obs.proxyNotOne', { host })}</>
  const source = (text: string) => (
    <a href={v.source} {...outside}>
      {text}
    </a>
  )
  if (!v.commit || !v.deploy) return <>{tr('obs.proxyNoCommit', { host, source: source(t('obs.proxySource')) })}</>
  return (
    <>
      {tr('obs.proxyRunning', {
        host,
        commit: source(v.commit.slice(0, 7)),
        run: (
          <a href={v.deploy} {...outside}>
            {t('obs.proxyRun')}
          </a>
        ),
      })}
    </>
  )
}

export function ProxyNote({ send, proxy, onChange }: { send: BridgeSend; proxy: ObserverState['proxy']; onChange: (s: ObserverState) => void }) {
  const [check, setCheck] = useState<Check | null>(null)
  const [address, setAddress] = useState(proxy.own ? proxy.url : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetchProxyVersion(proxy.url).then(
      (version) => alive && setCheck({ url: proxy.url, version }),
      () => alive && setCheck({ url: proxy.url, version: false }),
    )
    return () => {
      alive = false
    }
  }, [proxy.url])

  const apply = (url: string | null) => {
    setBusy(true)
    setError(null)
    // An address is only kept once a proxy answers there: a typo must not send the token anywhere.
    const answers = url == null ? Promise.resolve(true) : fetchProxyVersion(url).then(Boolean, () => false)
    answers
      .then((ok) => {
        if (!ok) throw new Error(t('obs.proxyNotOneShort'))
        return send({ type: 'setProxy', url })
      })
      .then(
        (s) => {
          onChange(s)
          if (url == null) setAddress('')
        },
        (e: unknown) => setError(message(e)),
      )
      .finally(() => setBusy(false))
  }

  return (
    <div className="stack gap-8">
      <p className="field-hint">{t('obs.privacySite')}</p>
      <p className="field-hint">
        <Running url={proxy.url} check={check} />
      </p>
      <details className="obs-own-proxy">
        <summary className="field-hint">{t('obs.proxyOwn')}</summary>
        <form
          className="stack gap-8"
          onSubmit={(e) => {
            e.preventDefault()
            const url = normalizeProxyUrl(address)
            if (url) apply(url)
            else setError(t('obs.proxyBadUrl'))
          }}
        >
          <p className="field-hint">
            {t('obs.proxyOwnText')}{' '}
            <a href={HOW_TO} {...outside}>
              {t('obs.proxyHowTo')} <IconExternal />
            </a>
          </p>
          <div className="row gap-8 wrap">
            <input
              className="input grow"
              type="url"
              inputMode="url"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="https://proxy.you.workers.dev"
              autoComplete="off"
              spellCheck={false}
              aria-label={t('obs.proxyAddress')}
            />
            <button type="submit" className="btn btn-sm" disabled={busy || !address.trim()}>
              {t('obs.proxyUse')}
            </button>
            {proxy.own && (
              <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => apply(null)}>
                {t('obs.proxyReset')}
              </button>
            )}
          </div>
          <ErrorBanner error={error} />
        </form>
      </details>
    </div>
  )
}
