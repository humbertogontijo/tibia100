import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastProvider } from './components/ui'
import { CatalogProvider } from './data/CatalogProvider'
import { MonsterCheckerProvider } from './data/monsterChecker'
import { NotificationsProvider } from './data/notifications'
import { routerBasename } from './lib/paths'
import { AboutPage } from './pages/About'
import { BriefPage } from './pages/Brief'
import { AccountPage } from './pages/Account'
import { AddCharacterPage } from './pages/AddCharacter'
import { CharacterPage, SharedCharacterPage } from './pages/Character'
import { ComparePage } from './pages/Compare'
import { ExplorePage } from './pages/Explore'
import { CollectionPage, CollectionsPage, SharedCollectionPage } from './pages/Collections'
import { HomePage } from './pages/Home'
import { SnapshotPage } from './pages/Snapshot'
import { StyleguidePage } from './pages/Styleguide'
import { ToolsPage } from './pages/Tools'
import { TodayImportPage } from './pages/TodayImport'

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
