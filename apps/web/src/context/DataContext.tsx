import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { loadRarity, type RarityMaps } from '../lib/rarity'
import { loadWikiCatalog, type WikiIndexes } from '../lib/wiki'

type DataState = {
  rarity: RarityMaps | null
  wiki: WikiIndexes | null
  loading: boolean
  error: string | null
}

const DataContext = createContext<DataState>({
  rarity: null,
  wiki: null,
  loading: true,
  error: null,
})

export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DataState>({
    rarity: null,
    wiki: null,
    loading: true,
    error: null,
  })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [rarity, wiki] = await Promise.all([loadRarity(), loadWikiCatalog()])
        if (!cancelled) setState({ rarity, wiki, loading: false, error: null })
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Failed to load data'
        if (!cancelled) setState({ rarity: null, wiki: null, loading: false, error: msg })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return <DataContext.Provider value={state}>{children}</DataContext.Provider>
}

export function useData() {
  return useContext(DataContext)
}