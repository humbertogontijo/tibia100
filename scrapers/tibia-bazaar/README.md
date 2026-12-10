# @tibia100/tibia-bazaar

Sync Tibia Char Bazaar auction facts and publish grouped rarity statistics for the SPA (`/data` at monorepo root).

## Data layout

Everything under `data/tibia-bazaar`, which is the `data` branch checked out as a git worktree (`bun
run data:pull` from the repo root; `bun run data:push "message"` commits, keeps the branch's last 7
commits and pushes). See the branch's own `README.md`.

| Path | Description |
|------|-------------|
| `auctions/YYYY-MM-DD.parquet` | One row per finished auction, one file per end date, sorted by auction id (zstd): the scraped fields as columns (`details` as a JSON string) |
| `derived/YYYY-MM-DD.parquet` | The same day's auctions as `auction_id` plus the derived fields, one column each |
| `stats/rarity.json.gz` | `{ population_n, min_auction_end_date, max_auction_end_date, rows }` |
| `manifest.json` | Schema version, population bounds, metric list |
| `state.json` | Scan bookkeeping: `epoch`, ids settled without a fact (`cancelled`, `dead` as id ranges), `running` auctions with their end time, summary fields |

The scraped columns keep what the auction page shows (names as listed, image ids), never ids looked
up in a catalog. Everything that needs a catalog (achievement ids from titles, quest keys, outfit
and mount ids, bestiary/bosstiary keys and progress, vocation, titles) goes in the day's `derived`
file, worked out in `src/derive.ts`. A derived file records the mapping that made it
(`derived_version`, a hash of the catalog files and derive code) and the auctions file it came from
(`source_hash`); `bun run bazaar:derive` (and every site build) rewrites the derived files where
either differs. A better mapping never needs a re-fetch, and never rewrites the scraped files.

## Sync

```bash
# from the repo root; safe to stop with Ctrl-C and resume later
bun run bazaar:sync
```

The sync asks tibia.com for every auction id from the newest one on the bazaar down to the
**epoch** (default `1910000`, about July 2025; change with `--epoch ID`, which is saved in
`state.json`). Each id is settled once:

| tibia.com shows | recorded as |
|---|---|
| a finished auction (sold or not) | a row in `auctions/<end date>.parquet` |
| a cancelled auction | `state.cancelled` |
| its "internal error" page (unused id, or an auction it no longer serves) | `state.dead` |
| an auction still running | `state.running` with its end time; asked again after it ends |

A fact keeps everything the auction page shows, so nothing needs scraping again for new
statistics: the flat lists the stats use (`achievement_ids`, `bestiary_slugs`, …) plus `details`
(General block, skills, items and store items with amounts and tiers, bestiary/bosstiary step and
kills, charms, blessings, imbuements, titles, gems, fragments, proficiencies, familiars …; see
`AuctionDetails` in `src/models.ts`). Every page of the paginated sections is fetched.

Facts store what the page shows, never a catalog lookup made at scrape time. Achievements are kept
as their titles (`achievement_names`) and turned into ids when facts are read, with whatever wiki
catalog is current. A new achievement therefore needs only `bun run wiki:build` and a site rebuild,
not a re-fetch; titles the catalog doesn't know yet are listed in the site build log.

Facts that are incomplete (`unknown_metrics`: a later page that failed to load) or written in an
older format (`schema` below `FACT_SCHEMA`) are fetched again and replaced.

**Speed.** tibia.com is behind a Cloudflare per-IP rate limit of roughly 20 requests per 30 s
(about 0.65/s), shared by page loads and the outfit/mount page requests. The sync paces itself at
`--rate 0.6` and backs off automatically on 429s, so throughput is about 0.5 auction ids per
second (~45k ids a day). Concurrency does not help; it only triggers the limit. Use the same
network for other tibia.com browsing sparingly while a scan runs, since it shares the budget.

Options: `--epoch ID`, `--rate N`, `--max-ids N`, `--flush-every N` (default 100),
`--recheck-dead`.

Other commands: `derive`, `rebuild-stats`, `repair [--dry-run]`, `fetch ID…`.

Set `TIBIA_FETCH_PROXY` or `HTTPS_PROXY` for outbound fetches if needed.

## Library

```ts
import { sync, rebuildRarityStats } from '@tibia100/tibia-bazaar'
```

HTML parsing uses **cheerio** only (no tibiapy): the auction header from the `.Auction` block and each section by its container id (`#Achievements`, `#BestiaryProgress`, …).