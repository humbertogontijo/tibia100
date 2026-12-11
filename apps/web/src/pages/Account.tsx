/**
 * The visitor's "account": everything that is theirs on Tibia100, kept in this browser. Their
 * saved characters, their preferences (every setting they can tweak elsewhere, in one place), their
 * notifications (each kind with its own sound; raids per character), and Tibia Observer, which
 * watches those characters' worlds, and the Network (sharing what players input from the game
 * with each other, over Nostr). All of it moves to another browser in one encrypted account
 * export; a single character has its own export. (Characters on the
 * Tibia account that aren't on Tibia100 yet are offered on the add page.)
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccountPreferences } from '../components/AccountPreferences'
import { CharacterCard } from '../components/CharacterBits'
import { MonsterNotifications, RaidNotifications } from '../components/NotificationSettings'
import { NostrSettings } from '../components/NostrSettings'
import { ReceiveBrowserDialog, SendBrowserDialog } from '../components/BrowserTransfer'
import { ExportCharacterDialog, ImportCharacterDialog } from '../components/CharacterTransfer'
import { IconDownload, IconExport, IconPlus } from '../components/icons'
import { useCatalogState } from '../data/CatalogProvider'
import { exportSettings } from '../data/accountSettings'
import { setMainCharacter, useCharacters, useMainCharacter } from '../data/characters'
import { useNostrSettings } from '../nostr/settings'
import { observerSend, onObserverChange } from '../observer/engine'
import { ObserverApp } from '../observer/ObserverApp'
import { ObserverPromo, useObserverStatus } from '../observer/ObserverPromo'
import { useT } from '../i18n'

export function AccountPage() {
  const { catalog } = useCatalogState()
  const characters = useCharacters()
  const status = useObserverStatus()
  const mine = characters.filter((c) => c.source.kind !== 'shared')
  const main = useMainCharacter()
  const t = useT()
  const [dialog, setDialog] = useState<'import' | 'export' | 'sendBrowser' | 'receiveBrowser' | null>(null)
  const hasObserver = status === 'linked'
  // Anything to carry: characters, Observer, or settings (Nostr's key and switches among them).
  // Reading the Nostr settings re-renders this when they change.
  const nostr = useNostrSettings()
  const hasSettings = useMemo(() => Object.keys(exportSettings()).length > 0, [nostr, characters]) // eslint-disable-line react-hooks/exhaustive-deps -- re-read when either changes
  const canSendBrowser = characters.length > 0 || hasObserver || hasSettings
  // Links like /account#notifications: the router doesn't scroll to the hash by itself.
  // `key` too: following the same link again scrolls again.
  const { hash, key } = useLocation()
  useEffect(() => {
    const el = hash ? document.getElementById(hash.slice(1)) : null
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    // A control to change (the main character picker): put the keyboard on it.
    el.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true })
  }, [hash, key])

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('acct.yourAccount')}</h1>
          <p>{t('account.sub')}</p>
        </div>
      </div>

      <section className="stack gap-12" aria-labelledby="account-chars">
        <div className="row between wrap gap-8">
          <h2 id="account-chars" className="section-title">
            {t('account.characters')}
          </h2>
          <div className="row gap-8 wrap">
            <button type="button" className="btn btn-sm" onClick={() => setDialog('import')}>
              <IconDownload /> {t('account.import')}
            </button>
            <button type="button" className="btn btn-sm" disabled={mine.length === 0} onClick={() => setDialog('export')}>
              <IconExport /> {t('account.export')}
            </button>
            <Link to="/add" className="btn btn-sm">
              <IconPlus /> {t('acct.addCharacter')}
            </Link>
          </div>
        </div>
        <ImportCharacterDialog open={dialog === 'import'} onClose={() => setDialog(null)} />
        {mine.length > 0 && (
          <ExportCharacterDialog open={dialog === 'export'} onClose={() => setDialog(null)} characters={mine} />
        )}
        {mine.length === 0 && (
          <p className="muted">{t('account.none')}</p>
        )}
        {mine.length > 1 && main && (
          <label id="main-character" className="row gap-8 wrap main-character">
            <span className="stack">
              <b>{t('account.main')}</b>
              <span className="muted small">{t('account.mainSub')}</span>
            </span>
            <select className="input prefs-select" value={main.id} onChange={(e) => setMainCharacter(e.target.value)}>
              {mine.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.world}
                </option>
              ))}
            </select>
          </label>
        )}
        {mine.length > 0 && (
          <div className="char-grid">
            {mine.map((c) => (
              <CharacterCard key={c.id} catalog={catalog} character={c} />
            ))}
          </div>
        )}
      </section>

      <section id="preferences" className="home-section stack gap-12" aria-labelledby="account-preferences">
        <div>
          <h2 id="account-preferences" className="section-title">
            {t('prefs.title')}
          </h2>
          <p className="muted mt-4">{t('prefs.sub')}</p>
        </div>
        <AccountPreferences />
      </section>

      <section id="notifications" className="home-section stack gap-12" aria-labelledby="account-notifications">
        <div>
          <h2 id="account-notifications" className="section-title">
            {t('notif.title')}
          </h2>
          <p className="muted mt-4">{t('notif.sub')}</p>
        </div>
        <div className="checker-controls">
          <MonsterNotifications />
          <RaidNotifications />
        </div>
      </section>

      <section className="home-section stack gap-12" aria-labelledby="account-observer">
        <h2 id="account-observer" className="section-title">
          Tibia Observer
        </h2>
        {status !== 'linked' && status !== 'loading' && <ObserverPromo compact />}
        <ObserverApp send={observerSend} listen={onObserverChange} />
      </section>

      <section id="network" className="home-section stack gap-12" aria-labelledby="account-network">
        <div>
          <h2 id="account-network" className="section-title">
            {t('net.title')}
          </h2>
          <p className="muted mt-4">{t('net.sub')}</p>
        </div>
        <NostrSettings />
      </section>

      <section className="home-section stack gap-12" aria-labelledby="account-browser">
        <div className="row between wrap gap-8">
          <div>
            <h2 id="account-browser" className="section-title">
              {t('browserTransfer.title')}
            </h2>
            <p className="muted mt-4">
              {t('browserTransfer.sub')}
            </p>
          </div>
          <div className="row gap-8 wrap">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!canSendBrowser}
              onClick={() => setDialog('sendBrowser')}
            >
              <IconExport /> {t('browserTransfer.sendBtn')}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setDialog('receiveBrowser')}>
              <IconDownload /> {t('browserTransfer.receiveBtn')}
            </button>
          </div>
        </div>
        <SendBrowserDialog
          open={dialog === 'sendBrowser'}
          onClose={() => setDialog(null)}
          characterCount={characters.length}
          hasObserver={hasObserver}
        />
        <ReceiveBrowserDialog open={dialog === 'receiveBrowser'} onClose={() => setDialog(null)} />
      </section>
    </div>
  )
}
