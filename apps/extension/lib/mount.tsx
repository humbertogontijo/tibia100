import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { browser } from 'wxt/browser'
import { unwrap, type BridgeResponse, type BridgeSend } from '@tibia-true-face/tibia-observer'
import '../../web/src/styles.css'
import { ObserverApp, type ObserverSurface } from '../../web/src/observer/ObserverApp'

const HOSTS = ['https://observer.tibia.com/*', 'https://www.tibia.com/*']

const send: BridgeSend = (req) => browser.runtime.sendMessage(req).then((res: BridgeResponse) => unwrap(res) as never)

/** Render the Observer UI in an extension page (popup or full page). */
export function mount(surface: Exclude<ObserverSurface, 'site'>) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ObserverApp
        send={send}
        surface={surface}
        requestHostAccess={() => browser.permissions.request({ origins: HOSTS })}
        openFullPage={() => {
          void browser.tabs.create({ url: browser.runtime.getURL('/observer.html') })
          window.close()
        }}
      />
    </StrictMode>,
  )
}
