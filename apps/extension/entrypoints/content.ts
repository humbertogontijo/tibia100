/**
 * Runs on the TrueFace site only. Relays window.postMessage requests from the page to the
 * background script and posts the answers back. Firefox has no `externally_connectable`, so this
 * is how the site talks to the extension in every browser.
 */
import { browser } from 'wxt/browser'
import { defineContentScript } from 'wxt/utils/define-content-script'
import { BRIDGE_EXTENSION, BRIDGE_PAGE, type BridgeRequest, type BridgeResponse } from '@tibia-true-face/tibia-observer'

export default defineContentScript({
  // Development builds add localhost (see wxt.config.ts).
  matches: ['https://humbertogontijo.github.io/tibia-true-face/*'],
  runAt: 'document_start',
  main() {
    const version = browser.runtime.getManifest().version
    document.documentElement.dataset.ttfExtension = version

    const post = (data: Record<string, unknown>) => window.postMessage({ source: BRIDGE_EXTENSION, ...data }, location.origin)

    window.addEventListener('message', (e: MessageEvent) => {
      if (e.source !== window || e.origin !== location.origin) return
      const data = e.data as { source?: string; id?: string; request?: BridgeRequest } | null
      if (data?.source !== BRIDGE_PAGE || typeof data.id !== 'string' || !data.request) return
      const id = data.id
      browser.runtime.sendMessage(data.request).then(
        (response: BridgeResponse) => post({ id, response }),
        (err: unknown) => post({ id, response: { ok: false, error: err instanceof Error ? err.message : String(err) } }),
      )
    })

    post({ type: 'ready', version })
  },
})
