import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastProvider } from './components/ui'
import { CatalogProvider } from './data/CatalogProvider'
import { CreatureCheckerProvider } from './data/creatureChecker'
import { routerBasename } from './lib/paths'
import { AboutPage } from './pages/About'
import { BriefPage } from './pages/Brief'
import { AccountPage } from './pages/Account'
import { AddCharacterPage } from './pages/AddCharacter'
import { CharacterPage, SharedCharacterPage } from './pages/Character'
import { CHARACTER_PATH, SelectCharacterRedirect } from './components/OpenCharacter'
import { CharacterBuildRedirect, OldCharacterToolRedirect } from './pages/CharacterTool'
import { ComparePage } from './pages/Compare'
import { ExplorePage } from './pages/Explore'
import { MapPage } from './pages/Map'
import { CollectionPage, CollectionsPage, SharedCollectionPage } from './pages/Collections'
import { HomePage } from './pages/Home'
import { SnapshotPage } from './pages/Snapshot'
import { ToolsPage } from './pages/Tools'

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
      {/* Above the router: the creature alarms keep sounding on every page. */}
      <CreatureCheckerProvider>
        <ToastProvider>
          <BrowserRouter basename={routerBasename()}>
            <ScrollToTop />
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<HomePage />} />
                <Route path="add" element={<AddCharacterPage />} />
                <Route path="character" element={<CharacterPage />} />
                <Route path="c" element={<Navigate to={CHARACTER_PATH} replace />} />
                <Route path="c/:id" element={<SelectCharacterRedirect to={CHARACTER_PATH} />} />
                <Route path="c/:id/today" element={<SelectCharacterRedirect to="/today" />} />
                <Route path="c/:id/build" element={<CharacterBuildRedirect />} />
                <Route path="c/:id/build/:planner" element={<CharacterBuildRedirect />} />
                <Route path="c/:id/:tool" element={<OldCharacterToolRedirect />} />
                <Route path="snapshot/local" element={<SharedCharacterPage />} />
                <Route path="snapshot/auction" element={<SnapshotPage />} />
                <Route path="today" element={<BriefPage />} />
                <Route path="compare" element={<ComparePage />} />
                <Route path="explore" element={<ExplorePage />} />
                <Route path="map" element={<MapPage />} />
                <Route path="collections" element={<CollectionsPage />} />
                <Route path="collections/shared" element={<SharedCollectionPage />} />
                <Route path="collections/:id" element={<CollectionPage />} />
                <Route path="account" element={<AccountPage />} />
                <Route path="tools" element={<ToolsPage />} />
                <Route path="tools/:tool" element={<ToolsPage />} />
                <Route path="about" element={<AboutPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </CreatureCheckerProvider>
    </CatalogProvider>
  )
}
