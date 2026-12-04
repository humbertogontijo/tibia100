import { defineConfig } from 'wxt'
import { EXTENSION_REPO } from '@tibia-true-face/tibia-observer'

/** Added to the content script's matches (entrypoints/content.ts) in development builds. */
const DEV_MATCHES = ['http://localhost/*', 'http://127.0.0.1/*']

const icons = Object.fromEntries([16, 32, 48, 128].map((s) => [s, `icons/icon-${s}.png`]))

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  zip: {
    artifactTemplate: 'trueface-extension-{{version}}-{{browser}}.zip',
    // Signed unlisted on AMO; no source upload needed.
    zipSources: false,
  },
  manifest: ({ browser }) => ({
    name: 'TrueFace · Tibia Observer',
    short_name: 'TrueFace',
    description:
      'Tibia Observer in your browser: raids, mini world changes, Char Bazaar and house alerts, and one-click imports for TrueFace.',
    icons,
    action: { default_title: 'Tibia Observer', default_icon: icons },
    permissions: ['storage', 'alarms', 'notifications'],
    host_permissions: ['https://observer.tibia.com/*', 'https://www.tibia.com/*'],
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'observer@tibia-true-face',
          strict_min_version: '140.0',
          // Signed release builds: Firefox's own update check reads this (published with each release).
          update_url: `https://github.com/${EXTENSION_REPO}/releases/latest/download/updates.json`,
          // Nothing is sent to us: Observer/tibia.com calls go to Tibia, the update check reads GitHub releases.
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
  }),
  hooks: {
    // Dev builds (`wxt`, `wxt build --mode development`) also bridge the local site.
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.mode !== 'development') return
      for (const cs of manifest.content_scripts ?? []) cs.matches = [...(cs.matches ?? []), ...DEV_MATCHES]
    },
  },
})
