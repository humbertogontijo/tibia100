import { Suspense, useMemo, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { CHARACTER_PATH } from './OpenCharacter'
import { MapDialogHost, MapProvider } from './map/MapDialog'
import { EntryDetailsProvider } from './OpenEntry'
import { NpcDetailsProvider } from './NpcDetails'
import { useActiveCharacter, useCharacters } from '../data/characters'
import { useTheme } from '../data/theme'
import { useUnsavedChanges } from '../data/storageHealth'
import { useCatalogState } from '../data/CatalogProvider'
import { CharacterSwitcher } from './CharacterSwitcher'
import { MonsterAlarmMenu } from './MonsterAlarmMenu'
import { BrandMark, IconAlert, IconMoon, IconSun } from './icons'
import { useSyncSiteCharacters } from '../observer/siteSync'
import { fmt, fmtDate, LANGS, setLang, useLang, useT, type Lang } from '../i18n'

export function Layout() {
  const [theme, setTheme] = useTheme()
  const t = useT()
  const { catalog, error } = useCatalogState()
  const characters = useCharacters()
  const unsaved = useUnsavedChanges()
  // Observer watches the worlds of your own characters only, not of ones shared with you.
  const own = useMemo(() => characters.filter((c) => c.source.kind !== 'shared'), [characters])
  useSyncSiteCharacters(own)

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
          </nav>
          <div className="topbar-actions">
            <MonsterAlarmMenu />
            <LanguagePicker />
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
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
            <div className="banner banner-danger mb-20" role="alert">
              <IconAlert />
              <span>{t('layout.catalogError', { error })}</span>
            </div>
          )}
          {unsaved && (
            <div className="banner banner-danger mb-20" role="alert">
              <IconAlert />
              <span>{t('layout.unsaved')}</span>
            </div>
          )}
          <MapProvider>
            <SiteDetails>
              <Suspense fallback={<PageLoading />}>
                <Outlet />
              </Suspense>
              <MapDialogHost />
            </SiteDetails>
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

/**
 * Monster, boss, item and NPC details anywhere on the site (the map dialog's lists, Today's cards,
 * the tools), for the active character. Pages with a character of their own have their own provider.
 */
function SiteDetails({ children }: { children: ReactNode }) {
  const { catalog } = useCatalogState()
  const character = useActiveCharacter() ?? undefined
  return (
    <EntryDetailsProvider catalog={catalog} character={character}>
      <NpcDetailsProvider world={character?.world.trim() ?? ''}>{children}</NpcDetailsProvider>
    </EntryDetailsProvider>
  )
}

/** While a page's chunk loads (first visit to that page). */
function PageLoading() {
  const t = useT()
  return (
    <p className="muted" role="status">
      {t('common.loading')}
    </p>
  )
}
