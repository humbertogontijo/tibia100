import { NavLink, Outlet } from 'react-router-dom'
import { useData } from '../context/DataContext'

const links = [
  { to: '/', label: 'Home', end: true as const },
  { to: '/characters', label: 'Characters', end: false as const },
  { to: '/compare', label: 'Compare', end: false as const },
  { to: '/statistics', label: 'Statistics', end: false as const },
]

export function Layout() {
  const { loading, error } = useData()

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden />
          <span className="brand-title">Tibia True Face</span>
          <span className="brand-sub">static</span>
        </div>
        <nav className="app-nav" aria-label="Main">
          {links.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      {loading && <p className="banner banner-info">Loading rarity & wiki catalog…</p>}
      {error && (
        <p className="banner banner-warn" role="alert">
          Data not loaded: {error}. Add files under <code>public/data/</code> (see README).
        </p>
      )}
      <main className="app-main">
        <Outlet />
      </main>
      <footer className="app-footer">
        Local characters stay in your browser (localStorage).
      </footer>
    </div>
  )
}