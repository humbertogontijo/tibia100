import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { exportBackup, importBackup, useCharacters } from '../data/characters'
import { useCatalogState } from '../data/CatalogProvider'
import { CharacterSwitcher } from './CharacterSwitcher'
import { BrandMark, IconAlert, IconMoon, IconSun } from './icons'
import { useToast } from './ui'
import { useSyncSiteCharacters } from '../observer/siteSync'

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
      toast(`Restored ${n} character${n === 1 ? '' : 's'} from backup`)
    } catch {
      toast('That file is not a tibia100 backup')
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" className="brand" aria-label="tibia100 home">
            <BrandMark />
            <span className="brand-name">
              tibia<span>100</span>
            </span>
          </Link>
          <nav className="nav" aria-label="Main">
            <NavItem to="/" end>
              Home
            </NavItem>
            <NavItem to="/compare">Compare</NavItem>
            <NavItem to="/explore">Explore</NavItem>
            <NavItem to="/tools">Tools</NavItem>
            <NavItem to="/about">How it works</NavItem>
          </nav>
          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            >
              {theme === 'dark' ? <IconSun /> : <IconMoon />}
            </button>
            <CharacterSwitcher />
          </div>
        </div>
      </header>

      <nav className="nav bottom-nav" aria-label="Main">
        <NavItem to="/" end>
          Home
        </NavItem>
        <NavItem to="/compare">Compare</NavItem>
        <NavItem to="/explore">Explore</NavItem>
        <NavItem to="/tools">Tools</NavItem>
      </nav>

      <main>
        <div className="container">
          {error && (
            <div className="banner banner-danger" role="alert" style={{ marginBottom: 20 }}>
              <IconAlert />
              <span>Couldn't load the game catalog ({error}). Check your connection and reload the page.</span>
            </div>
          )}
          <Outlet />
        </div>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <span>
            tibia100 is a fan site, not affiliated with CipSoft. Game data from TibiaWiki and TibiaData;
            {catalog
              ? ` comparisons from ${catalog.characters.toLocaleString()} characters sold on the Char Bazaar (updated ${new Date(
                  catalog.generatedAt,
                ).toLocaleDateString()}).`
              : ' comparisons from characters sold on the Char Bazaar.'}
            {' '}Your characters are stored only in this browser.
          </span>
          <span className="footer-links">
            <Link to="/about" className="linkish">
              How the score works
            </Link>
            <button type="button" className="linkish" onClick={download} disabled={!characters.length}>
              Download backup
            </button>
            <button type="button" className="linkish" onClick={() => fileRef.current?.click()}>
              Restore backup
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
