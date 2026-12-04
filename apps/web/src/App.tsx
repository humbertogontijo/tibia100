import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DataProvider } from './context/DataContext'
import { Layout } from './components/Layout'
import { routerBasename } from './lib/baseUrl'
import { HomePage } from './pages/Home'
import { CharactersPage } from './pages/Characters'
import { CharacterDetailPage } from './pages/CharacterDetail'
import { ComparePage } from './pages/Compare'
import { StatisticsPage } from './pages/Statistics'

export default function App() {
  return (
    <DataProvider>
      <BrowserRouter basename={routerBasename()}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="characters" element={<CharactersPage />} />
            <Route path="characters/:id" element={<CharacterDetailPage />} />
            <Route path="compare" element={<ComparePage />} />
            <Route path="statistics" element={<StatisticsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </DataProvider>
  )
}