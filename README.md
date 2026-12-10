# tibia100 bazaar data

This branch holds the Char Bazaar auctions the sync collects (run locally: `bun run bazaar:sync`).
It shares no history with `main` and keeps only its last 7 commits: older ones are squashed away on
every push, so the repository doesn't grow with each day's data. Never merge it into `main`.

In a clone of `main` it lives at `data/tibia-bazaar` as a git worktree (`bun run data:pull` sets it
up and brings it up to date; `bun run data:push "message"` commits, pushes and starts the Pages
deploy). In Actions it is a second checkout at the same path.

| Path | What |
|---|---|
| `auctions/YYYY-MM-DD.parquet` | One file per auction end date, rows sorted by auction id: what the auction page showed and nothing else (see `AuctionFact` in `scrapers/tibia-bazaar/src/models.ts`). Only a scrape changes these. |
| `derived/YYYY-MM-DD.parquet` | The same day's auctions (`auction_id`, same order) with what the site build reads: achievement ids, catalog keys and the rest worked out from the scraped fields (see `scrapers/tibia-bazaar/src/derive.ts`). Its metadata records the mapping version and a hash of the auctions file it was made from; either changing re-derives it, never touching the auctions file. |
| `state.json` | Scan bookkeeping: ids settled without an auction, auctions still running. |
| `stats/rarity.json.gz`, `manifest.json` | Holder counts per entry, and their bounds. |
