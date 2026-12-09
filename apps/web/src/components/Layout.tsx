import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { CHARACTER_PATH, useOpenCharacter } from './OpenCharacter'
import { MapProvider } from './map/MapDialog'
import { exportBackup, importBackup, isBackup, useCharacters } from '../data/characters'
import { saveFile } from '../lib/saveFile'
import { readTransfer, saveTransfer } from '../lib/transfer'
import { useCatalogState } from '../data/CatalogProvider'
import { CharacterSwitcher } from './CharacterSwitcher'
import { CreatureAlarmMenu } from './CreatureAlarmMenu'
import { BrandMark, IconAlert, IconMoon, IconSun } from './icons'
import { useToast } from './ui'
import { useSyncSiteCharacters } from '../observer/siteSync'
import { fmt, fmtDate, LANGS, setLang, useLang, useT, type Lang } from '../i18n'

type Theme = 'light' | 'dark'

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const t = localStorage.getItem('ttf.theme')
      if (t === 'light' || t === 'dark') return t
    } catch {
      /* storage blocked */
    }
    return systemTheme()
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  return [
    theme,
    () =>
      setTheme((t) => {
        const next = t === 'dark' ? 'light' : 'dark'
        try {
          localStorage.setItem('ttf.theme', next)
        } catch {
          /* storage blocked */
        }
        return next
      }),
  ]
}

export function Layout() {
  const [theme, toggleTheme] = useTheme()
  const t = useT()
  const { catalog, error } = useCatalogState()
  const characters = useCharacters()
  // Observer watches the worlds of your own characters only, not of ones shared with you.
  const own = useMemo(() => characters.filter((c) => c.source.kind !== 'shared'), [characters])
  useSyncSiteCharacters(own)
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const openCharacter = useOpenCharacter()

  function download() {
    saveFile(exportBackup(catalog), `Tibia100-backup-${new Date().toISOString().slice(0, 10)}.json`)
  }

  async function restore(file: File) {
    const text = await file.text()
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text)
    } catch {
      /* not JSON: not a backup */
    }
    if (isBackup(parsed)) {
      const n = importBackup(parsed, catalog)
      return toast(t('layout.restored', { n }))
    }
    // A single character (ours or Draptor's): the same as importing it.
    const read = readTransfer(text, catalog, file.name)
    if (!read || read.kind === 'auction' || read.kind === 'link' || read.kind === 'wrongFormat') return toast(t('layout.notBackup'))
    if (read.kind === 'needsCatalog') return toast(t('layout.draptorNoCatalog'))
    if (read.kind === 'draptor' && !read.name) return toast(t('layout.draptorNoName'))
    const { character, updated } = await saveTransfer(read, catalog)
    toast(updated ? t('share.updated', { name: character.name }) : t('share.added', { name: character.name }))
    openCharacter(character.id)
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" className="brand" aria-label={t('layout.home')}>
            <BrandMark />
            <span className="brand-name">
              tibia<span>100</span>
            </span>
          </Link>
          <nav className="nav" aria-label={t('nav.main')}>
            <NavItem to="/" end>
              {t('nav.home')}
            </NavItem>
            <NavItem to="/today">{t('nav.today')}</NavItem>
            <NavItem to={CHARACTER_PATH}>{t('nav.character')}</NavItem>
            <NavItem to="/compare">{t('nav.compare')}</NavItem>
            <NavItem to="/explore">{t('nav.explore')}</NavItem>
            <NavItem to="/tools">{t('nav.tools')}</NavItem>
            <NavItem to="/about" className="nav-about">
              {t('nav.about')}
            </NavItem>
          </nav>
          <div className="topbar-actions">
            <CreatureAlarmMenu />
            <LanguagePicker />
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('layout.toLight') : t('layout.toDark')}
              title={theme === 'dark' ? t('layout.light') : t('layout.dark')}
            >
              {theme === 'dark' ? <IconSun /> : <IconMoon />}
            </button>
            <CharacterSwitcher />
          </div>
        </div>
      </header>

      <nav className="nav bottom-nav" aria-label={t('nav.main')}>
        <NavItem to="/" end>
          {t('nav.home')}
        </NavItem>
        <NavItem to="/compare">{t('nav.compare')}</NavItem>
        <NavItem to="/explore">{t('nav.explore')}</NavItem>
        <NavItem to="/tools">{t('nav.tools')}</NavItem>
      </nav>

      <main>
        <div className="container">
          {error && (
            <div className="banner banner-danger" role="alert" style={{ marginBottom: 20 }}>
              <IconAlert />
              <span>{t('layout.catalogError', { error })}</span>
            </div>
          )}
          <MapProvider>
            <Outlet />
          </MapProvider>
        </div>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <span>
            {catalog
              ? t('layout.footerData', { n: fmt(catalog.characters), date: fmtDate(catalog.generatedAt) })
              : t('layout.footerNoData')}
          </span>
          <span className="footer-links">
            <Link to="/about" className="linkish">
              {t('layout.howScore')}
            </Link>
            <button type="button" className="linkish" onClick={download} disabled={!characters.length}>
              {t('layout.download')}
            </button>
            <button type="button" className="linkish" onClick={() => fileRef.current?.click()} title={t('layout.restoreHint')}>
              {t('layout.restore')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void restore(f)
                e.target.value = ''
              }}
            />
          </span>
        </div>
      </footer>
    </div>
  )
}

function NavItem({ to, end, className, children }: { to: string; end?: boolean; className?: string; children: ReactNode }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => [className, isActive ? 'active' : null].filter(Boolean).join(' ') || undefined}>
      {children}
    </NavLink>
  )
}

function LanguagePicker() {
  const lang = useLang()
  const t = useT()
  return (
    <label className="lang-picker" title={t('common.language')}>
      <span className="sr-only">{t('common.language')}</span>
      <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t('common.language')}>
        {LANGS.map((l) => (
          <option key={l.code} value={l.code}>
            {l.short} · {l.label}
          </option>
        ))}
      </select>
      <span className="lang-short" aria-hidden>
        {LANGS.find((l) => l.code === lang)!.short}
      </span>
    </label>
  )
}
