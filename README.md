# Tibia100

The road to 100% in Tibia. A fan site that scores how complete a character is (bestiary, bosstiary,
achievements and titles) and plans what to do next: where to hunt, which bosses to push, which
titles the character already qualifies for. No database, no accounts: characters live in the
visitor's browser.

**Live:** https://humbertogontijo.github.io/tibia100/

## The score

Nine categories: achievements, bestiary (completed
entries), bosstiary (bosses at Mastery), Animus Masteries, Echo Wardens (creatures that can have
one), outfits (with every addon), mounts, quests and titles. Each is a count of finished entries over
everything there is, rounded to a whole percent; the score is their average, rounded again. Every
category weighs the same; the radar groups them in four areas (bestiary, bosses, feats, collection)
only to draw them. Charm points, boss points and achievement points are shown beside the counts. A
second score counts only what a free account can get (the free flags in the game ids and the wiki;
titles have none and are left out). Visitors can leave categories out. The rules live in
[`packages/shared/src/completion.ts`](packages/shared/src/completion.ts); the maxima are counted over
the catalog, so they follow game updates. The character's score is
[`apps/web/src/lib/completion.ts`](apps/web/src/lib/completion.ts), the planner
[`planner.ts`](apps/web/src/lib/planner.ts) and the titles its data proves
[`titles.ts`](apps/web/src/lib/titles.ts). Bazaar percentiles leave
Echo Wardens out, which auctions don't show.

| Path | Role |
|------|------|
| [`apps/web`](apps/web) | React + Vite SPA |
| [`packages/bazaar-data`](packages/bazaar-data) | Scrapes finished Char Bazaar auctions → facts → site data |
| [`data/auctions`](data/auctions) | One JSON line per finished auction (committed, append-only) |
| [`scrapers/tibia-wiki`](scrapers/tibia-wiki) | TibiaWiki catalog (names, descriptions, classes, creature rarity, titles from the Cyclopedia page) |
| [`apps/observer-proxy`](apps/observer-proxy) | Cloudflare Worker that forwards the site's Observer calls to observer.tibia.com (which sends no CORS headers). Allowlisted endpoints and origins only; stores nothing. `bun run --cwd apps/observer-proxy deploy` (needs `wrangler login`). Also records server-save boot times on a cron (KV) and serves them at `/server-save/latest`, and each world's kills of world-spawning creatures since the kill-stats build at `/spawns/kills/<World>`. The site reads its URL from `VITE_WORKER_URL` |
| [`packages/shared`](packages/shared) | What the pipeline and the site both need: the site data contract (`siteData.ts`), the score rules (`completion.ts`), creature slugs and event windows |
| [`scrapers/game-ids`](scrapers/game-ids) | Game ids, the client's and Crystal Server's ids and spawns (`generated/`), joined onto the catalog by `bazaar-data` |
| [`scrapers/kill-stats`](scrapers/kill-stats) | How world-spawning bosses respawn and each world's last kills, from a year of [tibiamaps/tibia-kill-stats](https://github.com/tibiamaps/tibia-kill-stats) (`generated/bosses.json`; `bun run --cwd scrapers/kill-stats build`, run locally: it keeps a ~450 MB clone in `.cache/`). The Worker records the days since |
| [`scrapers/crystal-map`](scrapers/crystal-map) | Ways around the map from Crystal Server's world (stairs and holes with the engine's destinations, ladders, teleports, scripted levers and quest teleports, NPC travel, doors), as static data (`generated/links.json`; `bun run --cwd scrapers/crystal-map build`, sparse checkout in `.cache/`). |
| [`scrapers/subareas`](scrapers/subareas) | Every Cyclopedia subarea on every floor, grown from CipSoft's surface masks, map.dat's labels and NPCs, and TibiaWiki pins over TibiaMaps' walkable floors (plus the local client's minimap), with each subarea's tile count, spawns and how far to trust it (`generated/subareas.json`; `bun run --cwd scrapers/subareas fetch`, then `build`). `bun run evaluate` scores the method against CipSoft's own masks and NPC tags; results in its README. |
| [`packages/tibia-observer`](packages/tibia-observer) | Observer API client, the site's Observer request types, notification diffing |
| [`scrapers/server-save`](scrapers/server-save) | Server-save boot detection on TibiaData (`src/watch.ts`), run every minute around server save by the Worker's cron in `apps/observer-proxy` |

## How it fits together

1. `bazaar:sync` (run locally; tibia.com blocks CI runners) asks tibia.com for every auction id from
   the newest down to an epoch, keeps finished auctions as canonical facts (see
   `packages/bazaar-data/src/canon.ts` for key formats) and records the rest so they are never asked
   for again. Details and speed limits: [`packages/bazaar-data/README.md`](packages/bazaar-data/README.md#sync).
2. `site:data` joins facts with the wiki catalog into `apps/web/public/data/`. Every file's shape is
   defined once, in [`packages/shared/src/siteData.ts`](packages/shared/src/siteData.ts), which
   both the builder and the site import:
   - `catalog.json`: every trackable entry with a readable name and holder counts, the titles list,
     and the bazaar distribution of completion points
   - `bazaar/<xx>.json`: character name → auction id of its latest snapshot (256 shards by name
     hash), which powers "find my character" one-click import together with `auctions/`
   - `auctions/<xxx>.json`: every auction snapshot (4096 shards by auction id, ~10 KB gzipped
     each), which powers the read-only
     `/snapshot/auction#<id>` page
3. Pages builds the SPA with that data baked in.

Character data entry in the app:
- **Find by name**: Char Bazaar archive snapshot (if it was ever sold) + basics from TibiaData.
- **Achievements**: copy the character's edit page on tibia.com and paste it. Earned achievements are read
  from the page's checkboxes.
- **Everything else**: searchable checklists / sprite grids over the full catalog, or paste a list of names.
- **Sharing**: a character is encoded into the link fragment (`/snapshot/local#…`), so no backend is needed.

## Develop

```bash
bun install
bun run dev
```

`apps/web/public/data` (git-ignored) is built by `bun run site:data`. The dev server and
`vite build` rebuild it on their own when anything it comes from changed (`data/`, the wiki
catalog or `packages/bazaar-data/src`), and the dev server keeps watching those while it runs, so
a `bazaar:sync` in another terminal shows up after a reload it triggers itself. `SITE_DATA=skip`
turns this off; CI builds the data explicitly.

`apps/web/public/outfits` (committed) holds the sprite atlases every outfit, mount and creature
picture is drawn from: one PNG per looktype, with each frame and its colour template, plus
`creatures.json` (bestiary / bosstiary key and race id → monster looktype and colours). They are
packed from the frames tibiajs's qtclient extracts from the game assets, and creature looks come
from crystalserver's monster files (matched by `raceId` / `bossRaceId`) with tibia.gg Look Types
filling the gaps; rerun after outfits, mounts or creatures are added to the catalog:

Creature looks come first from the client's own static data (`scrapers/game-ids/generated/qtclient.json`,
`bun run --cwd scrapers/game-ids qtclient`); crystalserver and tibia.gg only fill what it doesn't list.

```bash
cd apps/web
python3 scripts/fetch-tibiagg-looks.py
python3 scripts/outfit-sprites.py ../../../tibiajs/apps/qtclient/data/aac/outfits \
  ../../../tibiajs/apps/crystalserver
```

`apps/web/public` (committed) holds the interface graphics we use from the client's
`graphics_resources.rcc`, at the RCC's own paths (`images/indicator_soulcore.png` lives at
`apps/web/public/images/indicator_soulcore.png`). `apps/web/scripts/cip-rcc-keep.txt` lists what we keep; add a
path or glob there and rerun to take more. After a client update, rerun: it reports changed and
missing files against `scripts/generated/cip-rcc.json`.

```bash
cd apps/web
python3 scripts/cip-rcc.py ../../../tibiajs/apps/cipsoft-data/assets          # copy the kept files
python3 scripts/cip-rcc.py ../../../tibiajs/apps/cipsoft-data/assets --list   # every path in the RCC
```

## Data jobs

```bash
bun run wiki:build       # refresh the TibiaWiki catalog (scrapers/tibia-wiki/generated/v1, the only copy)
bun run bazaar:sync      # fetch finished auctions newest → epoch (Ctrl-C safe, resumes)
bun run bazaar:repair    # one-off cleanup of facts from the old caption parser (idempotent)
bun run site:data
```

## Checks

```bash
bun run typecheck   # every workspace (CI runs the same)
bun run test        # every workspace's bun tests
```

## Design

The look is a small design system: tokens at the top of [`apps/web/src/styles.css`](apps/web/src/styles.css),
the rules in [`docs/design-system.md`](docs/design-system.md), and every token and shared component
drawn on the site's `/styleguide` page. `bun run test` fails when a style leaves the tokens
([`styles.test.ts`](apps/web/src/styles.test.ts)).

Architecture decisions are recorded in [`docs/adr`](docs/adr).
