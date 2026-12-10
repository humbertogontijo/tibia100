/** TibiaWiki pages through the MediaWiki API (tibia.fandom.com): wikitext by title, redirects followed. */

const API = 'https://tibia.fandom.com/api.php'
const UA = 'tibia100-catalog-builder'

/** "{{Mapper Coords|125.63|125.182|7|...}}" → [32063, 32182, 7]. Named arguments (`text=here`) may come first. */
export function mapperCoords(text: string): [number, number, number][] {
  const out: [number, number, number][] = []
  for (const m of text.matchAll(/\{\{\s*Mapper Coords\s*\|([^{}]*)\}\}/gi)) {
    const [x, y, z] = m[1]!.split('|').map((a) => a.trim()).filter((a) => !a.includes('='))
    const xm = x?.match(/^(\d+)\.(\d+)$/)
    const ym = y?.match(/^(\d+)\.(\d+)$/)
    if (xm && ym && z && /^\d+$/.test(z)) out.push([Number(xm[1]) * 256 + Number(xm[2]), Number(ym[1]) * 256 + Number(ym[2]), Number(z)])
  }
  return out
}

export type Page = { title: string; text: string }

/** Pages by requested title (after normalisation and redirects); missing titles are absent. */
export async function pages(titles: string[]): Promise<Map<string, Page>> {
  const out = new Map<string, Page>()
  for (let k = 0; k < titles.length; k += 50) {
    const batch = titles.slice(k, k + 50)
    const url = `${API}?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1&format=json&titles=${encodeURIComponent(batch.join('|'))}`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) throw new Error(`wiki: HTTP ${res.status}`)
    const q = ((await res.json()) as { query: WikiQuery }).query
    const hop = new Map<string, string>()
    for (const n of q.normalized ?? []) hop.set(n.from, n.to)
    for (const r of q.redirects ?? []) hop.set(r.from, r.to)
    const byTitle = new Map<string, Page>()
    for (const p of Object.values(q.pages)) {
      const text = p.revisions?.[0]?.slots.main['*']
      if (text) byTitle.set(p.title, { title: p.title, text })
    }
    for (const t of batch) {
      let at = t
      for (let i = 0; i < 3 && hop.has(at); i++) at = hop.get(at)!
      const p = byTitle.get(at)
      if (p) out.set(t, p)
    }
    await Bun.sleep(300)
  }
  return out
}
type WikiQuery = {
  normalized?: { from: string; to: string }[]
  redirects?: { from: string; to: string }[]
  pages: Record<string, { title: string; revisions?: { slots: { main: { '*': string } } }[] }>
}

/** `[[Target]]` / `[[Target|text]]` link targets in wikitext. */
export function linkTargets(text: string): string[] {
  return [...text.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].map((m) => m[1]!.trim())
}

/** Each title's canonical page title (after normalisation and redirects). */
export async function canonical(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (let k = 0; k < titles.length; k += 50) {
    const batch = titles.slice(k, k + 50)
    const url = `${API}?action=query&redirects=1&format=json&titles=${encodeURIComponent(batch.join('|'))}`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) throw new Error(`wiki: HTTP ${res.status}`)
    const q = ((await res.json()) as { query: WikiQuery }).query
    const hop = new Map<string, string>()
    for (const n of q.normalized ?? []) hop.set(n.from, n.to)
    for (const r of q.redirects ?? []) hop.set(r.from, r.to)
    for (const t of batch) {
      let at = t
      for (let i = 0; i < 3 && hop.has(at); i++) at = hop.get(at)!
      out.set(t, at)
    }
    await Bun.sleep(300)
  }
  return out
}
