/** Tools → Observer: the Observer UI through the extension, or how to install it. */
import { EXTENSION_LATEST_XPI, EXTENSION_LATEST_ZIP, EXTENSION_RELEASES_URL } from '@tibia100/tibia-observer'
import { IconDownload, IconExternal, IconInfo } from '../components/icons'
import { onExtensionChange, pageSend, useExtension } from './bridge'
import { ObserverApp } from './ObserverApp'

export function ObserverTool() {
  const version = useExtension()
  if (version) return <ObserverApp send={pageSend} surface="site" listen={onExtensionChange} />
  return <InstallExtension />
}

export function InstallExtension({ compact }: { compact?: boolean }) {
  return (
    <section className={`card ${compact ? '' : 'card-pad'} stack gap-16`}>
      <div>
        <h2 className="section-title">Install the tibia100 extension</h2>
        <p className="muted">
          Tibia Observer (raids, mini world changes, Char Bazaar and house alerts, your characters' status) only answers the
          official app and browser extensions, not websites. Link your account in the free tibia100 extension and it watches
          the worlds of your characters for mini world changes, raids and events, with desktop notifications and nothing to
          set up. It can also import achievements straight from tibia.com.
        </p>
      </div>
      <ol className="howto">
        <li>
          <div>
            <b>Chrome, Edge, Brave</b>
            <p>
              Download the zip and unzip it into a folder you'll keep. Open <code>chrome://extensions</code>, turn on{' '}
              <i>Developer mode</i>, click <i>Load unpacked</i> and pick the folder. When a new version is out, the extension
              shows an Update button.
            </p>
            <a className="btn btn-sm btn-primary" style={{ marginTop: 8 }} href={EXTENSION_LATEST_ZIP}>
              <IconDownload /> Download for Chrome
            </a>
          </div>
        </li>
        <li>
          <div>
            <b>Firefox</b>
            <p>Download the signed add-on and open it in Firefox (or drag it onto the browser window), then confirm.</p>
            <div className="row gap-8 wrap" style={{ marginTop: 8 }}>
              <a className="btn btn-sm btn-primary" href={EXTENSION_LATEST_XPI}>
                <IconDownload /> Download for Firefox
              </a>
              <a className="btn btn-sm btn-ghost" href={EXTENSION_RELEASES_URL} target="_blank" rel="noreferrer">
                All versions <IconExternal />
              </a>
            </div>
          </div>
        </li>
        <li>
          <div>
            <b>Allow access and reload this page</b>
            <p>Click the extension's icon, allow access to tibia.com, then come back here.</p>
          </div>
        </li>
      </ol>
      <div className="banner">
        <IconInfo />
        <span>
          The extension only talks to observer.tibia.com and www.tibia.com. Your Observer session stays in the extension on your
          computer.
        </span>
      </div>
    </section>
  )
}
