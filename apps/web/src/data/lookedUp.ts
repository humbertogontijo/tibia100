/**
 * What a compare slot holds, as it appears in the URL (`/compare?a=…&b=…`), so a reader can tell
 * where each side comes from:
 * - `local:<id>`: a character saved in this browser (the link only works here);
 * - `auction:<id>`: a Char Bazaar auction, looked up without saving it (works for anyone).
 */
import { useEffect, useState } from 'react'
import type { Catalog } from './catalog'
import type { Character } from './characters'
import { characterFromBazaar, findAuction, findInBazaar, normalizeName, type BazaarMatch } from './lookup'

export type CompareRef = { kind: 'local'; id: string } | { kind: 'auction'; id: number }

export const localRef = (id: string) => `local:${id}`
export const auctionRef = (id: number) => `auction:${id}`

export function parseRef(raw: string | null | undefined): CompareRef | null {
  if (!raw) return null
  const i = raw.indexOf(':')
  if (i < 0) return null
  const kind = raw.slice(0, i)
  const value = raw.slice(i + 1)
  if (!value.trim()) return null
  if (kind === 'local') return { kind, id: value }
  if (kind === 'auction') {
    const id = Number(value)
    return Number.isInteger(id) && id > 0 ? { kind, id } : null
  }
  return null
}

export function formatRef(ref: CompareRef): string {
  return ref.kind === 'local' ? localRef(ref.id) : auctionRef(ref.id)
}

export type LookedUp =
  | { state: 'loading'; name: string }
  | { state: 'found'; name: string; match: BazaarMatch; character: Character }
  | { state: 'missing'; name: string }
  | { state: 'error'; name: string; message: string }

const cache = new Map<string, Promise<BazaarMatch | null>>()

function cached(key: string, load: () => Promise<BazaarMatch | null>) {
  let p = cache.get(key)
  if (!p) {
    p = load()
    cache.set(key, p)
    p.catch(() => cache.delete(key))
  }
  return p
}

/** The last Char Bazaar sale of a character, by exact name. Kept for the session. */
export function searchBazaar(catalog: Catalog, name: string) {
  return cached(`${catalog.version}:name:${normalizeName(name)}`, () => findInBazaar(catalog, name))
}

/**
 * Look up an `auction:` ref in the Char Bazaar archive (null for a local one). Results are kept for
 * the session, so swapping sides is instant.
 */
export function useLookedUp(ref: CompareRef | null, catalog: Catalog | null): LookedUp | null {
  const lookup = ref && ref.kind !== 'local' ? ref : null
  const key = lookup ? formatRef(lookup) : null
  // Tagged with the ref it answers: right after the slot changes, the old answer must not be used.
  const [result, setResult] = useState<{ key: string; value: LookedUp } | null>(null)
  // Until it's found, an auction is shown by its number.
  const label = lookup ? `#${lookup.id}` : ''
  useEffect(() => {
    if (!lookup || !key || !catalog) return
    const setValue = (value: LookedUp) => setResult({ key, value })
    let live = true
    cached(`${catalog.version}:${key}`, () => findAuction(catalog, lookup.id)).then(
      (match) =>
        live &&
        setValue(
          match
            ? { state: 'found', name: match.name, match, character: characterFromBazaar(match) }
            : { state: 'missing', name: label },
        ),
      (e: unknown) => live && setValue({ state: 'error', name: label, message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
    // `key` stands for `lookup` and `label`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, catalog])
  if (!key) return null
  return result?.key === key ? result.value : { state: 'loading', name: label }
}
