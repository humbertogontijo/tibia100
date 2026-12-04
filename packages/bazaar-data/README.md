# @tibia-true-face/bazaar-data

Sync Tibia Char Bazaar auction facts and publish grouped rarity statistics for the SPA (`/data` at monorepo root).

## Data layout

| Path | Description |
|------|-------------|
| `data/facts/auctions/date=YYYY-MM-DD/auctions.jsonl.gz` | One `AuctionFact` JSON object per line (gzip) |
| `data/stats/rarity.json.gz` | `{ population_n, min_auction_end_date, max_auction_end_date, rows }` |
| `data/manifest.json` | Schema version, population bounds, metric list |
| `data/state.json` | `known_auction_ids` and summary fields for incremental sync |

## Scripts

```bash
bun run --cwd packages/bazaar-data sync [--floor-date YYYY-MM-DD] [--max-pages N] [--max-details N]
bun run --cwd packages/bazaar-data rebuild-stats
bun run --cwd packages/bazaar-data migrate-parquet
```

Set `TIBIA_FETCH_PROXY` or `HTTPS_PROXY` for outbound fetches if needed.

## Library

```ts
import { sync, rebuildRarityStats } from '@tibia-true-face/bazaar-data'
```

HTML parsing uses **cheerio** only (no tibiapy): history list rows from `.Auction` blocks; detail captions for achievements, bestiary, items, etc.