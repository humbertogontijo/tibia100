import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastProvider } from './components/ui'
import { CatalogProvider } from './data/CatalogProvider'
import { routerBasename } from './lib/paths'
import { AboutPage } from './pages/About'
import { AccountPage } from './pages/Account'
import { AddCharacterPage } from './pages/AddCharacter'
import { CharacterPage, SharedCharacterPage } from './pages/Character'
import { ComparePage } from './pages/Compare'
import { ExplorePage } from './pages/Explore'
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
      <ToastProvider>
        <BrowserRouter basename={routerBasename()}>
          <ScrollToTop />
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="add" element={<AddCharacterPage />} />
              <Route path="c/:id" element={<CharacterPage />} />
              <Route path="snapshot/:auctionId" element={<SnapshotPage />} />
              <Route path="s" element={<SharedCharacterPage />} />
              <Route path="compare" element={<ComparePage />} />
              <Route path="explore" element={<ExplorePage />} />
              <Route path="account" element={<AccountPage />} />
              <Route path="tools/observer" element={<Navigate to="/account" replace />} />
              <Route path="tools" element={<ToolsPage />} />
              <Route path="tools/:tool" element={<ToolsPage />} />
              <Route path="about" element={<AboutPage />} />
              <Route path="bosses" element={<Navigate to="/tools/creature-checker" replace />} />
              {/* Old routes */}
              <Route path="characters" element={<Navigate to="/" replace />} />
              <Route path="characters/:id" element={<Navigate to="/" replace />} />
              <Route path="statistics" element={<Navigate to="/explore" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </CatalogProvider>
  )
}
