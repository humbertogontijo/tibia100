# @tibia100/bazaar-data

Sync Tibia Char Bazaar auction facts and publish grouped rarity statistics for the SPA (`/data` at monorepo root).

## Data layout

| Path | Description |
|------|-------------|
| `data/auctions/date=YYYY-MM-DD/auctions.jsonl` | One `AuctionFact` JSON object per line, sorted by auction id. Plain text on purpose: git keeps a rewrite of a gzip file whole, but a plain file as the lines that changed. Older `auctions.jsonl.gz` partitions are still read and are replaced on their next write |
| `data/stats/rarity.json.gz` | `{ population_n, min_auction_end_date, max_auction_end_date, rows }` |
| `data/manifest.json` | Schema version, population bounds, metric list |
| `data/state.json` | Scan bookkeeping: `epoch`, ids settled without a fact (`cancelled`, `dead` as id ranges), `running` auctions with their end time, summary fields |

Facts keep what the auction page shows (names as listed, image ids), never ids looked up in a
catalog: mappings to game ids happen when facts are read, so a better mapping never needs a
re-fetch. Nothing is stored twice either: `bestiary_slugs`, `bosstiary_slugs` and `item_keys` are
rebuilt from `details`, and `achievement_ids` from `achievement_names`, so a stored row leaves them
out unless they differ (see `auctionFactToRow` / `rowToAuctionFact` in `src/models.ts`).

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
| a finished auction (sold or not) | a fact in `data/auctions` |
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

Other commands: `rebuild-stats`, `repair [--dry-run]`, `build-site [--out DIR]`.

Set `TIBIA_FETCH_PROXY` or `HTTPS_PROXY` for outbound fetches if needed.

## Library

```ts
import { sync, rebuildRarityStats } from '@tibia100/bazaar-data'
```

HTML parsing uses **cheerio** only (no tibiapy): the auction header from the `.Auction` block and each section by its container id (`#Achievements`, `#BestiaryProgress`, …).