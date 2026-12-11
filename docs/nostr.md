# Guide answers over Nostr: plan

Date: 2026-12-10 · Status: built (phases 0–5, see "What was built"); ADR [0007](adr/0007-share-events-and-nostr.md)

What players read from Guide NPCs about their world's world changes can be shared with other players
on the same world through Nostr, as an optional layer on top of the offline site. This plan starts
from `origin/main` (readings kept in the browser until server save, shared only as `?ws=` links)
and ignores the earlier Worker-based readings draft.

## Goals and ground rules

1. **The offline site stays the base.** Readings are saved in the browser until server save, and
   share links keep working. Everything works with Nostr off, and Nostr is off by default. Its code
   is a separate bundle (dynamic import) that loads only when a player turns it on. Only small
   stores of what the player set or sent here (settings, today's own post in `nostr/myDay.ts`) are
   in the main bundle, so pages can show them without loading Nostr.
2. **No server of ours.** No relay we run, and nothing new on the Worker (it stays for the Observer
   proxy and server-save times). The site is just another Nostr client on public relays, and every
   check happens in the visitor's browser.
3. **Nostr as it is normally used.** Players choose their relays (NIP-65) and own their key. Trust
   comes from who they follow and who they mute, plus character names anyone can check. There is no
   central "confirmed" and no reputation score.
4. **Guide answers only.** The World Board paste is dropped (Observer covers the board, apart from
   the bank robbery, which nobody would share since they profit from it). There are no "still true?"
   votes: players agree by reading the Guide themselves.

## What we give up without our own relay

| | Consequence | What the client does about it |
|---|---|---|
| **Deletion at server save** | Expiration (NIP-40) is a request: relays should stop serving expired events and may delete them late or never. Published readings are public and may stay forever | Send expiring events only to relays that list NIP-40 support, and say so where the player turns publishing on |
| **Moderation** | Nobody can remove a key everywhere | Each player's own mutes; votes and follows rank players for everyone |
| **Spam** | Anyone can flood our event kind on public relays | Validation, one vote per author, and verified characters or proof-of-work (see Trust) |
| **Reliability** | Public relays come and go, rate-limit, or start charging | Publish to several relays and read from several. A relay that can't be reached is skipped silently |
| **IP privacy** | Third-party relays see the IP of every visitor whose page reads them, not only publishers | Reading is always on (decided 2026-12-10); Account → Nostr says so. Sharing is off by default |

If the spike finds no public relays that meet the requirements (below), running a relay is the
fallback to reconsider. It is not part of this plan.

## Identity

- **Key.** By default the site makes a separate Tibia100 key and keeps it in the browser. The account
  export carries it, and the site can show it as `nsec`, or as a password-encrypted `ncryptsec`
  (NIP-49). Players can choose a NIP-07 browser extension instead (`window.nostr`, so the site
  never holds the key). The separate key is the default because published readings may stay public
  forever, and a separate key avoids tying them to the player's main Nostr identity. A NIP-46 remote
  signer (`bunker://…`) works too (built 2026-12-11).
- **How players appear to others:**
  - **Unverified:** only a short form of the key (`npub1x7k…f3a`), labeled "unverified". The site
    never shows a name for an unverified key, whatever its profile claims, so nobody can pose as
    someone's character.
  - **Verified:** the character name and world, like "Knightly (Antica) ✓". Following someone is
    "follow Knightly", not passing `npub` links around.
- **Profile.** With a Tibia100 key, the profile's (kind 0) name is the main verified character. With
  the player's own Nostr identity, the site only adds the character claims and leaves the rest of
  their profile alone.
- **Changing keys.** Before making a new key where a verified one already exists (for example a new
  browser without the account export imported), the site warns that verification would have to be
  done again.

## Character verification (NIP-39 style, checked by every client)

NIP-39 lists accounts on other platforms in a profile, each with a proof the reader checks (such as
a GitHub gist containing the `npub`). We add Tibia as a platform:

1. **Claim.** The player's profile lists `tibia:<Character Name>`. Published once.
2. **Prove.** The player puts the key's code in the character's comment on tibia.com. Done once: the
   code never changes for a key. It must **stay** in the comment, since each check reads the comment
   as it is now.
3. **Check.** Each visitor's browser fetches the character from TibiaData (as the site already does
   for lookups), checks the comment for the code, and checks that the character's world matches the
   reading's world. Results are cached for about a day. Nothing is stored on any server.
4. **Lapses on its own.** If the code is removed, or the character is sold and the comment rewritten,
   the next check fails. Nobody has to revoke anything.

The code is the full `npub` (63 characters) if tibia.com's comment limit allows. Otherwise it is
derived from the key with at least 64 bits: a shorter code could plausibly be matched by grinding
keys.

The verification screen says that TibiaData can take a few minutes to see a new comment, and that
the code must stay in the comment.

What verification can't do: TibiaData only lists who is online right now, so no visitor can check
that the character was online when the reading was made. Matching the world is the check that
remains.

## Event

**One post per player × world × server day** (decided 2026-12-10, kind 36107,
`share/kinds/day.ts`): everything the player shares about that world's day, so players vote on
the day, not on each thing in it. A newer post from the same player replaces the older (addressable,
same `d`), so the day grows as they input more; it goes out again only when it changed
(`nostr/publishing.ts` keeps today's content per world, `tibia100.nostrDay`).

| Field | Value |
|---|---|
| `kind` | 36107 (free in the NIPs README table and `nostr-protocol/registry-of-kinds` on 2026-12-10) |
| `d` and `w` | `<world>:<server day>`, lowercase, like `antica:2026-12-10` |
| `world` and `day` tags | The world and the server day |
| `content` | JSON `{ guide, miniWorldChanges, raids, events }`: guide answers (change, sentence, when read, count) and Observer's facts, without their rules |
| `expiration` (NIP-40) | 45 days, so the calendar can read the days past |
| `alt` (NIP-31) | A one-line summary for clients that don't know the kind |
| `nonce` (NIP-13) | Proof-of-work, 16 bits |

**Query.** Relays index single-letter tags, so the `w` tag gets a world's day (or a run of days,
for the calendar) in one filter: `{ kinds: [36107], "#w": ["<world>:<day>", …] }`.

**Validation.** Everything in a post is checked again: a guide answer counts only with a sentence
`GUIDE_ANSWERS` has for that change, read on that day and not after the post; facts are cleaned field
by field and must be on that world; `d`, `w`, `world` and `day` must agree.

**Raids and other changes during the day.** The whole post is sent again when something changes
(a raid's area, then its subarea, then its start). That's simpler than increments: readers never
merge a chain of partial posts, and relays keep only the newest. Observer is polled once a minute
and each poll's changes go in one post, so a busy day is a few dozen posts of a few kilobytes,
each replacing the last.

**Shared code.** Building and validating events lives in the site (`apps/web/src/share/`), since
only the site reads them; signing and relays in `apps/web/src/nostr/`, a lazy chunk.

The spec goes in this repo, shaped like a NIP. A NIP-89 handler (kind 31990, `bun run
nostr:handler`) tells other clients that Tibia100 opens these posts, at `/n/<naddr|nevent>`.

## Trust (all in the client)

Each player's own readings always win over shared ones. For everyone else's, per world change:

- **Counted:** an author counts once per world change (their newest event). Muted authors (kind
  10000) are left out. A stranger counts only if their event validates and either:
  - **they have a verified character on that world** (a character costs real playtime to make,
    unlike a key), or
  - **the event carries enough proof-of-work** (NIP-13): seconds for one reading, costly to flood
    with. The spike sets the difficulty from what a phone can do.
- **Order shown:** see "Follows, votes and mutes" below: players you follow first, then by their
  standing (votes on their days, and followers). Nothing is ever labeled "confirmed".
- **Following** is from the site: a player's name (its menu), Network → Receive, a signed link's
  "sent by", or an `npub` in Account → Network. (Reader lists and follow-this-reader links were
  built and dropped on 2026-12-11: public follows and votes do their job.)
- **Not done (considered 2026-12-11):** a minimum character level for verified characters to
  count, in case throwaway characters show up.

## Phases

### Phase 0: Drop the World Board paste (on main, before any Nostr work)

- Remove the board steps from "Read from the game", the board part of `parseConsole`, `BOARD_LINES`,
  and the board section of the share format.
- Bump the share-link version and reject old links: they only last until server save, so no
  decoder is kept for them (no migrations for dropped fields).
- The "Mini world changes" card keeps showing what Observer reports.

### Phase 1: Spec and spike (throwaway)

- **Kind.** Pick the kind, and write the event spec and an ADR.
- **Public relays.** For each candidate, check:
  - **It accepts our kind.** Some relays only accept known kinds.
  - **It supports `#d` filters.**
  - **It lists NIP-40 support** in its NIP-11 document.
  - **Its rate limits, and whether it requires proof-of-work or payment.**

  The 2–3 that pass become the defaults, kept in the site's config and editable by players.
- **Library.** Measure the lazy bundle size (`nostr-tools`, or `@noble/curves` with our own event
  code).
- **Timing.** Measure the time to a world's first answers, and proof-of-work time on a phone.
- **Verification details.**
  - **Comment length:** tibia.com's comment limit, which decides between the full `npub` and a
    derived code.
  - **NIP-39 placement:** where NIP-39 puts identity claims today (kind 0 profile tags, or a
    dedicated kind).
- **Exit criteria:** the bundle size and latency are acceptable, and enough public relays meet the
  requirements.

### Phase 2: Reading (no key needed)

- **Account → Nostr:**
  - **A "Show what other players read" switch,** off by default.
  - **A relay list:** the defaults, or the player's NIP-65 read relays once they have a key.
- **Today:** with the switch on, Today queries the character's world-day, refreshes while the page
  is visible, validates, and merges with this device's readings. It shows counts, but no names yet.
- **Offline:** a relay that can't be reached is skipped silently, like the Worker today.

### Phase 3: Publishing

- **Key:** made on the site (default), or a NIP-07 extension.
- **A "Publish what I read" switch,** off by default, with the privacy notice.
- **Outbox:** saving a reading signs one event per answer and puts them in an outbox kept in the
  browser. The outbox sends them to the player's write relays (by default the defaults that support
  NIP-40) when online and retries later. Events that expired before they could be sent are dropped.
  Readings can be signed offline and go out once the device is back online.
- **Proof-of-work:** added while the author has no verified character on that world.

### Phase 4: Character verification

- **Account:** a "Verify a character" flow: the code, where it goes on tibia.com, a check button,
  and the warning that it must stay in the comment.
- **Profile:** the `tibia:<name>` claim. The name is set only when the key is the site's own.
- **Checks:** each visitor's browser checks authors against TibiaData, cached for about a day.
- **Display:** verified authors show by character name. Unverified ones show only as a short `npub`.

### Phase 5: Follows and mutes

- **Existing lists:** read the player's follow list (kind 3) and mute list (kind 10000) from their
  relays, if they have them.
- **In the site:** follow and mute, by character name when verified, publishing the follows.

### Phase 6: Finishing (built 2026-12-11)

- **NIP-89 handler (kind 31990)** and the `/n/…` page that opens a post other apps link to.
- **NIP-65:** a site-made key publishes its relay list; a key brought from elsewhere can add its list's relays.
- **NIP-46 remote signers.**
- **Existing lists:** a brought key's kind 3 follows and kind 10000 public mutes count here (Phase 5).
- **A live relay subscription** for the world's day.

Considered and not done: a minimum character level for verified characters to count.

## Privacy notice (shown when either switch is turned on)

> What you publish goes to public relays run by others. It may be kept after server save, and it is
> linked to your key, and to your character if you verify one. Those relays see your IP address.
> Reading what others published also connects you to them.

## What was built (2026-12-10)

The open decisions went the recommended way: proof-of-work (difficulty 16, about 60 ms on a laptop)
for strangers without a verified character; a key made here by default (an `nsec` or a NIP-07
extension instead); verification optional; no minimum level.

**One shape for everything shared** (ADR 0007). Every link the site makes is now events in the
fragment of `/s#…` (`share/link.ts`), the same events relays carry:

| Kind | What | Carried by |
|---|---|---|
| 36102 | A character snapshot (was `/snapshot/local#…`) | Links |
| 36103 | A collection (was `/collections/shared#…`) | Links |
| 36107 | A player's day on a world: guide answers, Observer's facts, and in a link the Dream Scar turn (kept 45 days) | Links, relays |
| 10011 | A player's verified characters (NIP-39 `["i", "tibia:<name>", <Name>]`) | Relays |
| 30000 | The players a key follows (NIP-51 follow set, `d` `tibia100-follows`) | Relays |
| 7 | A vote on a player's day (NIP-25: `+` right, `-` wrong, `0` taken back) | Relays |
| 5 | A player deleting their day post (NIP-09, by its address `a`, with `k` 36107) | Relays |

(36100 and 36101, a guide answer and a Dream Scar turn on their own, were dropped on 2026-12-11:
the day post carries both, so a link and the network bring the same thing.)

**Observer's facts.** The Worker no longer keeps a world log (no D1, no `/Shared/*`). A player with
Observer linked shares its mini world changes, raids and events in their day post; only world facts,
never their rules. Players reading Nostr get them merged into Observer's answer
(`shared: true`), linked or not.

**Default relays:** `wss://nos.lol`, `wss://relay.primal.net`, `wss://offchain.pub`,
`wss://nostr.mom`. All four list NIP-40, accepted our kinds with `#d` queries in about 200 ms, and
accept the `#w` filter (checked read-only; that they index `w` on stored events is still to be seen
with real events). relay.damus.io didn't connect, nostr.wine wants payment, snort lacks NIP-40.

**Follows, votes and mutes** (decided 2026-12-10, after a short-lived "star"):

- **Follow** is public: each player's follows are one NIP-51 follow set (kind 30000, `d` =
  `tibia100-follows`, with proof of work, `publishFollows`). Not kind 3: with an extension key that
  would overwrite the player's real Nostr follow list.
- **👍 Right / 👎 Wrong** on a player's day (their day post; decided 2026-12-10, votes on each
  item made no sense): in Network → Receive above their share, and in the menu on their name
  wherever their stamp shows. A NIP-25 reaction (kind 7, `+` / `-`, tags `e`, `a`, `p`, `k`, with proof of work). Only each
  voter's newest reaction counts, so taking a vote back is a newer `0` (no NIP-09 deletion, which
  relays may ignore; day posts are the one place we send one, below). Other Nostr clients see them as likes and dislikes; we label them for
  what they mean here, whether the share was accurate. The player's own votes are kept here
  (`data/votes.ts`).
- **Votes outlast re-sends:** a vote points at the day post's address (`a`), so it still counts
  after the post is sent again as the day grows. The player's own vote remembers the version it was
  cast on; when the post changed since, their vote shows "changed since your vote" to check again.
- **Weights, one step of web of trust:** a follow or vote from someone you follow counts 3, from
  anyone else who counts (verified, proof of work) 1, never from the author.
- **A player's score:** right minus wrong on their days in the last 30 days, plus their followers.
- **Order** (`compareSharers`): players you follow, then score, then standing, then most guide
  answers, then the latest. Where players differ, the first in that order wins.
- **Mutes** stay on this device and hide a player.
- **Deleting a day post** (Network → Send): a NIP-09 deletion of the post's address, so every
  version goes (`deleteDay`). Automatic sharing then leaves that world alone for the day, until the
  player posts by hand (`nostr/myDay.ts`). Readers drop deleted posts themselves, for relays that
  ignore deletions, and a live watch drops one as its deletion arrives.

**Account → Network** (changed 2026-12-11): receiving is by hand unless "Receive automatically" is
on. Sharing is one switch, "Automatically share new data with the network": the player's whole day
(world changes input from Guide NPCs and, with Observer linked, its mini world changes, raids and
events) goes out as it grows; no per-kind switches, since players vote on the day as a whole.
Turning sharing on makes a key when there is none. Nostr speaks for the account's
**main character** (picked under Characters, else the first one added): it's the one verified.
Relays are a list with add and remove. Each relay shows how it has been doing in this browser: when it last answered or couldn't be
reached, the last post it took or turned down (with the relay's reason), and whether it is skipped
for not keeping expiring posts (`nostr/relayHealth.ts`, kept only in this browser). That is how we
find out whether the public defaults are enough, before considering a relay of our own.

**One Network button on Today** (decided 2026-12-10). It opens one dialog with two tabs, so the
direction is never in doubt: **Receive** and **Send** (`components/Network.tsx`). Receive never
lists the player's own key: what they send isn't received back.

**Receiving, by hand or automatic** (decided 2026-12-10). New visitors start by hand, so they
learn it's a network of players, not a server: **Receive** searches the relays when opened and
shows the **players** who shared something about the world today, not items (`loadSharers`,
`SharerList`). They're small cards in a grid (about nine across), searchable by name: the name
(verified), Follow with the follower count, their vote score, and how many world changes, mini
world changes, raids and events they shared. The clicked card's share shows below the grid with
Today's tiles. The player picks whose share to add. The order (see Follows, votes and mutes) is
the one automatic receiving uses too: where players differ, the one higher wins. Added items are
kept on this device until server save (`data/imported.ts`, stamped `SharedStamp`) and can be
cleared from the same tab. Share links land in the same store through the same grid, stamped
"sent in a link by …" (or "from a link" when unsigned). **Receive automatically** (Account →
Network, or the "Manual / Automatic" switch in the Receive tab) shows what others share live instead, never kept; turning it on
clears today's hand-picked data. There is no "clear" while automatic: muting an author is the
way, or turning automatic off. Imported data can go into the player's own link, never onto the
network under their key.

The Account section is **Network**; the key and relays sit in its **Nostr** subsection.

**Two ways to share:** automatically (Account → Network), or by hand from **Send**, both the same
day post: **Copy a link** (the player's day, what they added from others, and the Dream Scar turn,
as `/s#…`) and **Post my day** (only the player's own; makes a key on first use). Posting by hand is
replaced by a note while automatic sharing is on. Either way the post goes out only when it changed.

**Reading costs** (2026-12-11): a world's shared day is kept 50 seconds (`loadWorldDays`), so the
Observer engine's minute read and Today's world changes share one relay query; players' followers
and scores are kept 10 minutes. Verification checks at most 2 claimed characters per author, 4
TibiaData lookups at a time. The outbox replaces a queued event only with one that would replace it
on a relay (replaceable and addressable kinds), so queued votes never overwrite each other.

**Live** (2026-12-11): with automatic receiving on, one relay subscription stays open for the
worlds Today shows and the Observer engine's worlds (`watchWorlds`, `nostr/hooks.ts`), from the
last server save, so reopening it also catches up. A new post is weighed in after 1.5 seconds (a
burst becomes one update), Today's world changes update, and the engine merges the shared facts into
Observer's last answer again without calling Observer (`sharedChanged`). It closes while the tab is
hidden, follows server save to the next day's filter, and relays reconnect by themselves (resuming
from their last event). While it's open, a world's day is read again only every 10 minutes (for
votes and standing, which aren't watched); with every relay gone, reads fall back to the 50-second
cache and the next minute tries to open it again.

**Keys from elsewhere** (2026-12-11): besides the key made here, a player can bring an `nsec`, a
NIP-07 extension, or a **NIP-46 remote signer** (`bunker://…` or a NIP-05 name pointing to one; the
bunker keeps the key and the site keeps only its session key, `tibia100.nostrBunker`, which moves
with the account export). For a key brought from elsewhere, its own Nostr **follow list (kind 3)
and public mute list (kind 10000)** count here as followed and muted (`nostr/profileLists.ts`,
read at most daily); nothing is copied into the site's lists or published, and what's followed or
muted here wins. Account → Network → Relays can **add the relays from its NIP-65 list**. A **key made
here publishes its NIP-65 list** (kind 10002) with the site's relays, again whenever they change,
so other Nostr apps know where its posts are.

**NIP-89** (2026-12-11): the site's handler note (kind 31990, `d` = `tibia100`, `k` = 36107) is
published once with the site's own key (`bun run nostr:handler`, which prints it;
`NOSTR_APP_NSEC=… bun run nostr:handler --publish` sends it). It points other apps at
`/n/<naddr|nevent>`, which reads the post from the relays (and the code's relay hints) and shows it
like a link (`NostrPostPage`).
