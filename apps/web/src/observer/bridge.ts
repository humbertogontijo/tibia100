/**
 * Talk to the tibia100 browser extension from the site. Its content script marks the page with
 * `<html data-ttf-extension>` and relays window.postMessage requests to the extension.
 */
import { useEffect, useState } from 'react'
import {
  BRIDGE_DATASET_KEY,
  BRIDGE_EXTENSION,
  BRIDGE_PAGE,
  unwrap,
  type BridgeResponse,
  type BridgeSend,
} from '@tibia100/tibia-observer'

const TIMEOUT_MS = 60_000

export function extensionVersion(): string | null {
  return document.documentElement.dataset[BRIDGE_DATASET_KEY] ?? null
}

/** Extension version, or null when it isn't installed (re-checks when the content script announces itself). */
export function useExtension(): string | null {
  const [version, setVersion] = useState(extensionVersion)
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { source?: string; type?: string; version?: string } | null
      if (e.source === window && d?.source === BRIDGE_EXTENSION && d.type === 'ready') setVersion(d.version ?? extensionVersion())
    }
    window.addEventListener('message', onMessage)
    setVersion(extensionVersion())
    return () => window.removeEventListener('message', onMessage)
  }, [])
  return version
}

export const pageSend: BridgeSend = (request) =>
  new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage)
      reject(new Error('The extension did not answer. Reload the page and try again.'))
    }, TIMEOUT_MS)
    function onMessage(e: MessageEvent) {
      const d = e.data as { source?: string; id?: string; response?: BridgeResponse } | null
      if (e.source !== window || d?.source !== BRIDGE_EXTENSION || d.id !== id) return
      window.clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      try {
        resolve(unwrap(d.response) as never)
      } catch (err) {
        reject(err)
      }
    }
    window.addEventListener('message', onMessage)
    window.postMessage({ source: BRIDGE_PAGE, id, request }, location.origin)
  })

/**
 * Tell the extension which characters are saved on the site (most recently updated first), so it
 * watches their worlds on Observer. Sent when the list of names/worlds changes; the extension
 * decides whether anything on Observer has to change.
 */
export function useSyncSiteCharacters(characters: { name: string; world: string; updatedAt: string }[]) {
  const version = useExtension()
  const payload = JSON.stringify(
    [...characters]
      .filter((c) => c.world.trim())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({ name: c.name, world: c.world })),
  )
  useEffect(() => {
    if (!version) return
    // Older extensions answer "Unknown request"; nothing to do about it here.
    pageSend({ type: 'syncSiteCharacters', characters: JSON.parse(payload) }).catch(() => {})
  }, [version, payload])
}

/** Run `fn` whenever the extension says its Observer data changed (new poll result, synced rules…). */
export function onExtensionChange(fn: (keys: string[]) => void): () => void {
  const onMessage = (e: MessageEvent) => {
    const d = e.data as { source?: string; type?: string; keys?: unknown } | null
    if (e.source !== window || e.origin !== location.origin || d?.source !== BRIDGE_EXTENSION || d.type !== 'changed') return
    fn(Array.isArray(d.keys) ? d.keys.map(String) : [])
  }
  window.addEventListener('message', onMessage)
  return () => window.removeEventListener('message', onMessage)
}
