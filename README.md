# Tibia100

The road to 100% in Tibia. A fan site that scores how complete a character is (bestiary, bosstiary,
achievements and titles) and plans what to do next: where to hunt, which bosses to push, which
titles the character already qualifies for. No accounts: characters live in the visitor's browser.
The only servers are small Cloudflare Workers: a proxy for Tibia Observer (`apps/proxy`) and the
server-save times (`apps/server-save`), both deployed only by `.github/workflows/workers.yml`.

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

Everything the scrapers produce lands in [`data/`](data) (the `@tibia100/data` workspace), one
folder per source; the site build (`packages/site-data`) reads it from there.

| Path | Role |
|------|------|
| [`apps/web`](apps/web) | React + Vite SPA |
| [`apps/proxy`](apps/proxy) | The Observer proxy, a Cloudflare Worker that only forwards the site's Observer calls to observer.tibia.com (which sends no CORS headers): allowlisted endpoints and origins, no storage binding, no logs (the token passes through; players who share Observer's world facts do it themselves, on Nostr: [docs/nostr.md](docs/nostr.md)). It reports the commit it runs at `/version`, which the site shows where an account is linked, and a player can deploy their own copy and point the site at it ([apps/proxy/README.md](apps/proxy/README.md)). The site reads its URL from `VITE_PROXY_URL` |
| [`apps/server-save`](apps/server-save) | Server save, three Workers. The **store** (`src/store`, Worker `server-save`) holds the boot times in a Durable Object (`ServerSaveStore`) and serves them at `/latest` and `/<YYYY-MM-DD>` (uncached while a cycle is open; older cycles from KV). The **watchers** (`src/watch`, one cron Worker per shard: `server-save-0`, `server-save-1`) each read the world list and the page of every world in their share still down, every minute from server save on, and fold them into the store's cycle. Two because ~90 world pages a minute exceed one free-plan run's 50 subrequests. The site reads the store's URL from `VITE_SERVER_SAVE_URL` |
| [`packages/shared`](packages/shared) | What the pipeline and the site both need: the site data contract (`siteData.ts`), the score rules (`completion.ts`), the Parquet range reader, creature slugs and event windows |
| [`packages/site-data`](packages/site-data) | Joins the bazaar facts with the catalogs into `apps/web/public/data/` (`bun run site:data`); rebuilds only the stages whose inputs changed |
| [`packages/tibia-observer`](packages/tibia-observer) | Observer API client, the site's Observer request types, notification diffing |
| [`packages/tibiadata`](packages/tibiadata) | The TibiaData source (api.tibiadata.com): where its answers are and how they read (worlds, boosted, characters), used by the site and the Worker alike; plus server-save boot detection on its world list (`src/watch.ts`), run every minute around server save by the server-save Workers |
| [`packages/kill-stats`](packages/kill-stats) | The kill statistics source, behind one interface (`KillStatsSource`; today [tibiamaps/tibia-kill-stats](https://github.com/tibiamaps/tibia-kill-stats)): where they are, how their files read, and `catchUp`, the days since the build, which the spawn chances tool reads in the browser and keeps in localStorage |
| [`packages/tibiamaps`](packages/tibiamaps) | TibiaMaps' map images (tibiamaps.github.io/tibia-map-data): where each floor is and its bounds, for the site's map and the scripts that download them |
| [`packages/subareas`](packages/subareas) | Every Cyclopedia subarea on every floor, grown from CipSoft's surface masks, map.dat's labels and NPCs, and TibiaWiki pins over TibiaMaps' walkable floors, with each subarea's tile count, spawns and how far to trust it (`data/subareas/subareas.json`; `bun run --cwd packages/subareas build`). `bun run evaluate` scores the method against CipSoft's own masks and NPC tags; results in its README |
| [`scrapers/tibia-bazaar`](scrapers/tibia-bazaar) | Scrapes finished Char Bazaar auctions into facts (`bun run bazaar:sync`, local only) |
| `data/tibia-bazaar` | Finished auctions as Parquet, one file per end date (`auctions/` as scraped, `derived/` with the catalog ids worked out), plus sync state and rarity stats. Lives on the `data` branch (only its last 7 commits are kept), mounted here as a git worktree: `bun run data:pull` |
| [`scrapers/tibia-wiki`](scrapers/tibia-wiki) | TibiaWiki catalog (names, descriptions, classes, creature rarity, titles from the Cyclopedia page) into `data/tibia-wiki/v1` (`bun run wiki:build`) |
| [`scrapers/tibia-client`](scrapers/tibia-client) | The official client's static data and map labels (`data/tibia-client/`; `staticdata`, `mapdata`) |
| [`scrapers/crystal-server`](scrapers/crystal-server) | Crystal Server's world: spawns, NPCs, bosses and the ways around the map (stairs, ladders, teleports, scripted levers, NPC travel, doors) as static data (`data/crystal-server/`; `bun run --cwd scrapers/crystal-server build`, sparse checkout in `.cache/`) |
| [`scrapers/kill-stats`](scrapers/kill-stats) | How world-spawning bosses respawn and each world's last kills, from a year of kill statistics read through `packages/kill-stats` (`data/kill-stats/bosses.json`; `bun run --cwd scrapers/kill-stats build`, run locally: it keeps a ~450 MB clone in `.cache/`) |
| [`scrapers/tibiamaps`](scrapers/tibiamaps) | Downloads TibiaMaps' floor images into `data/tibiamaps/` for `packages/subareas` |

## How it fits together

1. `bazaar:sync` (run locally; tibia.com blocks CI runners) asks tibia.com for every auction id from
   the newest down to an epoch, keeps finished auctions as canonical facts (see
   `scrapers/tibia-bazaar/src/canon.ts` for key formats) and records the rest so they are never asked
   for again. Details and speed limits: [`scrapers/tibia-bazaar/README.md`](scrapers/tibia-bazaar/README.md#sync).
   Only run locally: `bun run data:pull` first, then the sync, then `bun run data:push "message"`,
   which commits to the `data` branch, backs the auctions up off GitHub and starts the Pages deploy.
   It refuses a push that would shrink `auctions/` (a broken sync). The backup
   ([`scripts/data-backup.ts`](scripts/data-backup.ts)) is append-only and content-addressed in the
   `tibia100-backups` Workers KV namespace; `bun run data:restore` brings one back into
   `data/tibia-bazaar-restore`.
2. `site:data` joins facts with the wiki catalog into `apps/web/public/data/`. Every file's shape is
   defined once, in [`packages/shared/src/siteData.ts`](packages/shared/src/siteData.ts), which
   both the builder and the site import:
   - `catalog.json`: every trackable entry with a readable name and holder counts, the titles list,
     and the bazaar distribution of completion points
   - `auctions.parquet`: every auction snapshot and its row in the "who had it" lists, newest
     first, which powers the read-only `/snapshot/auction#<id>` page
   - `names.parquet`: character name → its latest snapshot, which powers "find my character"
   - `holders.parquet`: which auctions had each entry
   - `scores.parquet`: percentile thresholds per combination of counted categories, over every
     eligible auction, for "ahead of N% of characters" (the home page's average character is in
     `catalog.json`, also over all of them)

   The site never downloads these whole: it reads a few byte ranges per lookup (HTTP Range;
   [`packages/shared/src/parquetTable.ts`](packages/shared/src/parquetTable.ts)). Each is sorted by
   its lookup key in row groups of 2,048 rows, whose footer statistics say which group holds a key,
   with ~8 KB pages and an offset index, so a lookup is the footer (cached), the group's key column
   with the page index, then one page: about 3 round trips and 25 KB.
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
bun run data:pull   # bazaar data from the data branch into data/tibia-bazaar
bun run dev
```

`apps/web/public/data` (git-ignored) is built by `bun run site:data`. The dev server and
`vite build` rebuild it on their own when anything it comes from changed (`data/`, the wiki
catalog or `scrapers/tibia-bazaar/src`), and the dev server keeps watching those while it runs, so
a `bazaar:sync` in another terminal shows up after a reload it triggers itself. `SITE_DATA=skip`
turns this off; CI builds the data explicitly.

`apps/web/public/outfits` (committed) holds the sprite atlases every outfit, mount and creature
picture is drawn from: one PNG per looktype, with each frame and its colour template, plus
`creatures.json` (bestiary / bosstiary key and race id → monster looktype and colours). They are
packed from rendered outfit frames extracted from the game assets, and creature looks come
from the official client's static data (`data/tibia-client/staticdata.json`,
`bun run --cwd scrapers/tibia-client staticdata`); crystalserver's monster files (matched by
`raceId` / `bossRaceId`) and tibia.gg Look Types only fill what it doesn't list. Rerun after
outfits, mounts or creatures are added to the catalog:

```bash
cd apps/web
python3 scripts/fetch-tibiagg-looks.py
python3 scripts/outfit-sprites.py <path-to-extracted-outfits> [<path-to-crystalserver>]
```

`apps/web/public` (committed) holds the interface graphics we use from the client's
`graphics_resources.rcc`, at the RCC's own paths (`images/indicator_soulcore.png` lives at
`apps/web/public/images/indicator_soulcore.png`). `apps/web/scripts/cip-rcc-keep.txt` lists what we keep; add a
path or glob there and rerun to take more. After a client update, rerun: it reports changed and
missing files against `scripts/generated/cip-rcc.json`.

```bash
cd apps/web
python3 scripts/cip-rcc.py <path-to-tibia-client>          # copy the kept files
python3 scripts/cip-rcc.py <path-to-tibia-client> --list   # every path in the RCC
```

## Data jobs

```bash
bun run wiki:build       # refresh the TibiaWiki catalog (data/tibia-wiki/v1, the only copy)
bun run bazaar:sync      # fetch finished auctions newest → epoch (Ctrl-C safe, resumes)
bun run bazaar:repair    # one-off cleanup of facts from the old caption parser (idempotent)
bun run site:data
```

## Checks

```bash
bun run typecheck   # every workspace (CI runs the same)
bun run lint        # the rules of hooks and their dependency lists (apps/web)
bun run test        # every workspace's bun tests
```

## Design

The look is a small design system: tokens at the top of [`apps/web/src/styles.css`](apps/web/src/styles.css),
the rules in [`docs/design-system.md`](docs/design-system.md), and every token and shared component
drawn on the site's `/styleguide` page. `bun run test` fails when a style leaves the tokens
([`styles.test.ts`](apps/web/src/styles.test.ts)).

Architecture decisions are recorded in [`docs/adr`](docs/adr).
