import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { exportBackup, importBackup, useCharacters } from '../data/characters'
import { useCatalogState } from '../data/CatalogProvider'
import { CharacterSwitcher } from './CharacterSwitcher'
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
  useSyncSiteCharacters(characters)
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)

  function download() {
    const blob = new Blob([exportBackup()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `tibia100-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function restore(file: File) {
    try {
      const n = importBackup(await file.text())
      toast(t('layout.restored', { n }))
    } catch {
      toast(t('layout.notBackup'))
    }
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
            <NavItem to="/compare">{t('nav.compare')}</NavItem>
            <NavItem to="/explore">{t('nav.explore')}</NavItem>
            <NavItem to="/tools">{t('nav.tools')}</NavItem>
            <NavItem to="/about">{t('nav.about')}</NavItem>
          </nav>
          <div className="topbar-actions">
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
          <Outlet />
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
            <button type="button" className="linkish" onClick={() => fileRef.current?.click()}>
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

function NavItem({ to, end, children }: { to: string; end?: boolean; children: ReactNode }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? 'active' : undefined)}>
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
