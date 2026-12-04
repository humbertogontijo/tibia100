/**
 * Talk to the TrueFace browser extension from the site. Its content script marks the page with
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
} from '@tibia-true-face/tibia-observer'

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
