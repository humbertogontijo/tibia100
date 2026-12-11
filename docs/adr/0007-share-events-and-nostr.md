# 7. Everything shared is a Nostr event; links and relays carry the same events

Date: 2026-12-10 · Status: accepted

## Context

The site shared things in four unrelated ways: a character as `/snapshot/local#…`, a collection as
`/collections/shared#…`, a day's reading as `/today/import?ws=…`, and Observer's world facts
through the Worker, which kept every linked player's poll in D1 and merged it into everyone's answer.
Each link had its own format and decoder. The Worker log made us hold data about worlds on our side
and run a database for it. And the site should work without a server we control.

## Decision

- **One shape.** Everything the site shares is a Nostr event (NIP-01): `apps/web/src/share/event.ts`.
  Each kind of thing is a `ShareCodec` (`share/kinds/`): value → event, event → checked value.
  Ours are addressable kinds (free in the NIPs list and the registry of kinds on 2026-12-10):
  36102 a character snapshot, 36103 a collection, and 36107 a player's day on a world, which both
  links and relays carry. Verified characters are NIP-39 (10011), public follows a NIP-51 follow set
  (30000), votes NIP-25 reactions (7).
- **Two carriers.** A link (`/s#<deflated events>`, `share/link.ts`) works with no server and no
  Nostr; public Nostr relays (`apps/web/src/nostr/`) carry the same events when the player turns
  that on. So anything that goes through Nostr can also go as a link. A link is signed only with a
  key made here (silently) and says who sent it; without a key it is unsigned.
- **Nostr is optional and ours to lose.** No relay of our own: the defaults are public relays the
  player can change. Trust is decided in each browser (follows, votes, mutes, a character
  verified through its tibia.com comment, proof-of-work for strangers): `nostr/trust.ts`.
- **The Worker keeps nothing.** Its world log (D1) and `/Shared/*` endpoints are gone. A player with
  Observer linked can share its mini world changes, raids and events in their day post; everyone
  else reads them from the relays.
- **The World Board paste is gone.** Observer shows the same, and nobody would share a profitable
  mini world change anyway.
- The Nostr code is a lazy chunk, downloaded when a page reads the relays or sharing is on.

## Consequences

One reader (`pages/Share.tsx`) for every link; old links stop working (they were snapshots, or
lasted until server save). Players without Observer see world facts only if someone with Observer
shares them (reading is always on). A player can delete their day's post (NIP-09), but a relay
may ignore that, so what is published may stay; relays see the reader's IP; the Account card says
so. We depend on public relays staying free and accepting our
kinds: the relay list is editable, and links keep working without any.
