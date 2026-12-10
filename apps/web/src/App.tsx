import { lazy, useEffect, type ComponentType } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastProvider } from './components/ui'
import { CatalogProvider } from './data/CatalogProvider'
import { MonsterCheckerProvider } from './data/monsterChecker'
import { NotificationsProvider } from './data/notifications'
import { routerBasename } from './lib/paths'
import { HomePage } from './pages/Home'

/**
 * Every page but the home page is its own chunk, fetched when first opened (the layout shows a
 * placeholder meanwhile; see `Layout`).
 */
function page<M>(load: () => Promise<M>, name: keyof M) {
  return lazy(() => load().then((m) => ({ default: m[name] as ComponentType })))
}
const AboutPage = page(() => import('./pages/About'), 'AboutPage')
const BriefPage = page(() => import('./pages/Brief'), 'BriefPage')
const AccountPage = page(() => import('./pages/Account'), 'AccountPage')
const AddCharacterPage = page(() => import('./pages/AddCharacter'), 'AddCharacterPage')
const CharacterPage = page(() => import('./pages/Character'), 'CharacterPage')
const SharedCharacterPage = page(() => import('./pages/Character'), 'SharedCharacterPage')
const ComparePage = page(() => import('./pages/Compare'), 'ComparePage')
const ExplorePage = page(() => import('./pages/Explore'), 'ExplorePage')
const CollectionsPage = page(() => import('./pages/Collections'), 'CollectionsPage')
const CollectionPage = page(() => import('./pages/Collections'), 'CollectionPage')
const SharedCollectionPage = page(() => import('./pages/Collections'), 'SharedCollectionPage')
const SnapshotPage = page(() => import('./pages/Snapshot'), 'SnapshotPage')
const StyleguidePage = page(() => import('./pages/Styleguide'), 'StyleguidePage')
const ToolsPage = page(() => import('./pages/Tools'), 'ToolsPage')
const TodayImportPage = page(() => import('./pages/TodayImport'), 'TodayImportPage')

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export default function App() {
  return (
    <CatalogProvider>
      {/* Above the router: the raid and monster alarms keep sounding on every page. */}
      <NotificationsProvider>
        <MonsterCheckerProvider>
          <ToastProvider>
            <BrowserRouter basename={routerBasename()}>
              <ScrollToTop />
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<HomePage />} />
                  <Route path="add" element={<AddCharacterPage />} />
                  <Route path="character" element={<CharacterPage />} />
                  <Route path="snapshot/local" element={<SharedCharacterPage />} />
                  <Route path="snapshot/auction" element={<SnapshotPage />} />
                  <Route path="today" element={<BriefPage />} />
                  <Route path="today/import" element={<TodayImportPage />} />
                  <Route path="compare" element={<ComparePage />} />
                  <Route path="explore" element={<ExplorePage />} />
                  <Route path="collections" element={<CollectionsPage />} />
                  <Route path="collections/shared" element={<SharedCollectionPage />} />
                  <Route path="collections/:id" element={<CollectionPage />} />
                  <Route path="account" element={<AccountPage />} />
                  <Route path="tools" element={<ToolsPage />} />
                  <Route path="tools/:tool" element={<ToolsPage />} />
                  <Route path="about" element={<AboutPage />} />
                  {/* The design system's living reference: not in the nav (see docs/design-system.md). */}
                  <Route path="styleguide" element={<StyleguidePage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </ToastProvider>
        </MonsterCheckerProvider>
      </NotificationsProvider>
    </CatalogProvider>
  )
}
