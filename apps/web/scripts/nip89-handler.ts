/**
 * The site's NIP-89 handler: a public note (kind 31990) telling other Nostr apps that Tibia100 opens
 * our day posts (kind 36107), at `/n/<naddr|nevent>` (`pages/Share.tsx`, NostrPostPage). An app that
 * meets one of our posts can then offer "open in Tibia100" instead of showing raw JSON.
 *
 * Published once (again only when the site's address or the kinds change), signed with the site's
 * own key, kept out of the repo:
 *
 *   bun run nostr:handler                                   print the note, send nothing
 *   NOSTR_APP_NSEC=nsec1… bun run nostr:handler --publish   sign it and send it to the default relays
 *
 * The note is addressable (`d` = tibia100): publishing again replaces it.
 */
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { SimplePool } from 'nostr-tools/pool'
import * as nip19 from 'nostr-tools/nip19'
import { KIND } from '../src/share/event'
import { DEFAULT_RELAYS } from '../src/nostr/settings'

const SITE = 'https://humbertogontijo.github.io/tibia100'
const open = `${SITE}/n/<bech32>`

const note = {
  kind: 31990,
  created_at: Math.floor(Date.now() / 1000),
  tags: [
    ['d', 'tibia100'],
    ['k', String(KIND.day)],
    ['web', open, 'naddr'],
    ['web', open, 'nevent'],
    ['web', open],
  ],
  content: JSON.stringify({
    name: 'Tibia100',
    display_name: 'Tibia100',
    about: "Tibia players' days on their worlds: world changes, raids and events, shared by the players who saw them.",
    website: `${SITE}/`,
    picture: `${SITE}/favicon.svg`,
  }),
}

if (!process.argv.includes('--publish')) {
  console.log(JSON.stringify(note, null, 2))
  console.log('\nNothing sent. To publish: NOSTR_APP_NSEC=nsec1… bun run nostr:handler --publish')
  process.exit(0)
}

const nsec = process.env.NOSTR_APP_NSEC ?? ''
let sk: Uint8Array
try {
  const d = nip19.decode(nsec)
  if (d.type !== 'nsec') throw new Error()
  sk = d.data
} catch {
  console.error('NOSTR_APP_NSEC must be the site key as nsec1…')
  process.exit(1)
}

const signed = finalizeEvent(note, sk)
const pool = new SimplePool()
const results = await Promise.allSettled(pool.publish(DEFAULT_RELAYS, signed))
results.forEach((r, i) => console.log(`${DEFAULT_RELAYS[i]}: ${r.status === 'fulfilled' ? 'took it' : `refused (${String(r.reason)})`}`))
console.log(`\nHandler: ${nip19.naddrEncode({ kind: 31990, pubkey: getPublicKey(sk), identifier: 'tibia100', relays: DEFAULT_RELAYS.slice(0, 2) })}`)
pool.close(DEFAULT_RELAYS)
process.exit(results.some((r) => r.status === 'fulfilled') ? 0 : 1)
