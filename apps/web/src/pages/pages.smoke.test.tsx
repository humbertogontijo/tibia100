/**
 * Every page renders (server-side, so no effects run) inside the real layout and providers, with no
 * catalog yet and with a small one. Catches a page that throws while rendering: a missing provider,
 * a bad import, data read before it can exist. Behaviour stays with the lib/data tests.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const g = globalThis as Record<string, unknown>
const saved = { localStorage: g.localStorage, window: g.window }
beforeAll(() => {
  const store = new Map<string, string>()
  g.localStorage ??= {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
})
afterAll(() => {
  g.localStorage = saved.localStorage
  g.window = saved.window
})

/** Route path → the page module and its export, as App.tsx wires them. */
const PAGES: [path: string, load: () => Promise<Record<string, unknown>>, name: string][] = [
  ['/', () => import('./Home'), 'HomePage'],
  ['/add', () => import('./AddCharacter'), 'AddCharacterPage'],
  ['/character', () => import('./Character'), 'CharacterPage'],
  ['/snapshot/local', () => import('./Character'), 'SharedCharacterPage'],
  ['/snapshot/auction', () => import('./Snapshot'), 'SnapshotPage'],
  ['/today', () => import('./Brief'), 'BriefPage'],
  ['/today/import', () => import('./TodayImport'), 'TodayImportPage'],
  ['/compare', () => import('./Compare'), 'ComparePage'],
  ['/explore', () => import('./Explore'), 'ExplorePage'],
  ['/collections', () => import('./Collections'), 'CollectionsPage'],
  ['/collections/shared', () => import('./Collections'), 'SharedCollectionPage'],
  ['/collections/x', () => import('./Collections'), 'CollectionPage'],
  ['/account', () => import('./Account'), 'AccountPage'],
  ['/tools', () => import('./Tools'), 'ToolsPage'],
  ['/about', () => import('./About'), 'AboutPage'],
  ['/styleguide', () => import('./Styleguide'), 'StyleguidePage'],
]

async function render(path: string, Page: ComponentType, withCatalog: boolean): Promise<string> {
  const { Layout } = await import('../components/Layout')
  const { ToastProvider } = await import('../components/ui')
  const { StaticCatalogProvider } = await import('../data/CatalogProvider')
  const { NotificationsProvider } = await import('../data/notifications')
  const { MonsterCheckerProvider } = await import('../data/monsterChecker')
  const { testCatalog } = await import('../data/catalog.fixtures')
  const catalog = withCatalog
    ? testCatalog({
        bestiary: [{ key: 'rat', name: 'Rat', holders: 10, class: 'Mammal', difficulty: 'Harmless', loc: ['Thais'] }],
        bosstiary: [{ key: 'zug', name: 'Zugurosh', holders: 3, class: 'Bane' }],
        achievement: [{ key: '1', name: 'First', holders: 50, points: 3, grade: 1, secret: false, category: 'misc' }],
        outfit: [{ key: 'citizen', name: 'Citizen', holders: 100, addons: [40, 30, 20], male: 1, female: 2, type: null, default: true }],
        mount: [{ key: 'horse', name: 'Horse', holders: 30, ids: [] }],
        population: { achievement: 100, bestiary: 100, bosstiary: 100, quest: 100, outfit: 100, mount: 100 },
        // The top-level fields every real catalog has (SiteCatalog).
        version: 'test',
        generatedAt: '2026-12-10T00:00:00.000Z',
        window: { from: '2026-03-23', to: '2026-12-09' },
        characters: 100,
        auctions: { total: 100 },
        files: {},
        distribution: {},
        pointsDistribution: [],
        scoreAverage: { n: 100, shares: {} },
        titlePopulation: 100,
        animusPopulation: 100,
        echoPopulation: 100,
        echoSince: '2026-01-01',
        worlds: ['Antica'],
      })
    : null
  const route = path.replace(/\/x$/, '/:id')
  return renderToString(
    <StaticCatalogProvider catalog={catalog}>
      <NotificationsProvider>
        <MonsterCheckerProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <Routes>
                <Route element={<Layout />}>
                  <Route path={route} element={<Page />} />
                </Route>
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </MonsterCheckerProvider>
      </NotificationsProvider>
    </StaticCatalogProvider>,
  )
}

for (const withCatalog of [false, true]) {
  describe(withCatalog ? 'pages with a catalog' : 'pages before the catalog loads', () => {
    for (const [path, load, name] of PAGES) {
      test(`${path} renders`, async () => {
        const Page = (await load())[name] as ComponentType
        expect(Page).toBeFunction()
        const html = await render(path, Page, withCatalog)
        expect(html).toContain('topbar')
      })
    }
  })
}
