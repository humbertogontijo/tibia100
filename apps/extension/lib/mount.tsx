import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { browser } from 'wxt/browser'
import { BRIDGE_WATCHED_KEYS, unwrap, type BridgeResponse, type BridgeSend } from '@tibia100/tibia-observer'
import '../../web/src/styles.css'
import { ObserverApp, type ListenForChanges, type ObserverSurface } from '../../web/src/observer/ObserverApp'

const HOSTS = ['https://observer.tibia.com/*', 'https://www.tibia.com/*']

const watched = new Set<string>(BRIDGE_WATCHED_KEYS)

/** Extension pages see storage changes directly (the site hears them through the content script). */
const listen: ListenForChanges = (fn) => {
  const onChanged = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && Object.keys(changes).some((k) => watched.has(k))) fn()
  }
  browser.storage.onChanged.addListener(onChanged)
  return () => browser.storage.onChanged.removeListener(onChanged)
}

const send: BridgeSend = (req) => browser.runtime.sendMessage(req).then((res: BridgeResponse) => unwrap(res) as never)

/** Render the Observer UI in an extension page (popup or full page). */
export function mount(surface: Exclude<ObserverSurface, 'site'>) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ObserverApp
        send={send}
        surface={surface}
        listen={listen}
        requestHostAccess={() => browser.permissions.request({ origins: HOSTS })}
        openFullPage={() => {
          void browser.tabs.create({ url: browser.runtime.getURL('/observer.html') })
          window.close()
        }}
      />
    </StrictMode>,
  )
}
