import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { loadCatalog, type Catalog } from './catalog'
import { attachCatalog } from './characters'

type State = { catalog: Catalog | null; error: string | null }

const Ctx = createContext<State>({ catalog: null, error: null })

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ catalog: null, error: null })
  useEffect(() => {
    let live = true
    loadCatalog().then(
      (catalog) => {
        attachCatalog(catalog)
        if (live) setState({ catalog, error: null })
      },
      (e: unknown) => live && setState({ catalog: null, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [])
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>
}

/** A fixed catalog state, for rendering without loading one (the page smoke tests). */
export function StaticCatalogProvider({ catalog, children }: { catalog: Catalog | null; children: ReactNode }) {
  return <Ctx.Provider value={{ catalog, error: null }}>{children}</Ctx.Provider>
}

export const useCatalogState = () => useContext(Ctx)
