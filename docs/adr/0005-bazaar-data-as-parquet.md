# 5. Bazaar data as Parquet, stored and served

Date: 2026-12-10 · Status: accepted

## Context

The bazaar's auctions were JSON lines in `main` (every sync grew the history), the site build
re-mapped every auction on every run (~2 min), and the site shipped them as ~8,700 JSON shards
(`bazaar/`, `auctions/`, `holders/`).

## Decision

- **Storage.** Auctions live on the orphan `data` branch (last 7 commits kept, see
  `scripts/data-branch.sh`), mounted at `data/tibia-bazaar`. The sync runs locally only (tibia.com
  answers GitHub's runners with 429s); `bun run data:push` commits it and starts the Pages deploy.
  One Parquet file per end date:
  `auctions/<day>.parquet` holds only what the scrape returned; `derived/<day>.parquet` the catalog
  mapping of the same rows. A derived file records its mapping version and the hash of its auctions
  file and is re-derived when either changes, so a mapping change never rewrites scraped data.
- **Serving.** The site build writes `auctions.parquet`, `names.parquet`, `holders.parquet` and
  `scores.parquet` (one row of percentile thresholds per combination of counted categories, so a
  score is ranked against every eligible auction rather than a sample shipped in `catalog.json`;
  shapes in `packages/shared/src/siteData.ts`) and the browser reads them by HTTP Range
  (`packages/shared/src/parquetTable.ts`), never whole. They are written with hyparquet-writer, not
  DuckDB, which writes no page index and no row group under 2,048 rows.
- **Layout for lookups.** Sorted by the lookup key; row groups of 2,048 rows whose key column keeps
  exact min/max statistics (no other column keeps statistics, so the footer stays a few KB); ~8 KB
  pages with an offset index; one JSON column for a snapshot rather than a column per field (a row
  read costs a page per column). `catalog.json` carries each file's byte and footer length, so the
  footer is one exact request.
- **Fewer round trips.** The reader fetches a group's key column and the offset indexes it will need
  in parallel, keeps every range it fetched, and pages warm the footers of the files a lookup is
  about to read (`warmBazaar`). An auction by id is 3 round trips cold (footer, key column + page
  index, page; ~25 KB), 1 once its group is known; a name is 3 after warming.
- Whole-file JSON (`catalog.json`, `spawns.json`, `areas.json`, `creatures.json`) stays JSON: it is
  read whole, where Parquet only adds decoding.

## Consequences

One shard lookup used to be one request of ~11 KB; it is now 3 round trips of ~25 KB, and the site
ships a Parquet reader (~24 KB gzipped). In exchange the site serves three files instead of
thousands, and the same files can answer column queries across every auction. A host must serve the
files with Range support and without compressing them in transit (the reader checks the reported
size against the catalog's).

GitHub Pages compresses every type it serves as `application/octet-stream` (`.parquet`, `.bin`,
`.arrow`, `.zst`, `.sqlite`, …) and `.wasm`, and counts Range requests in the compressed bytes. It
serves archives and media as stored (`.zip`, `.gz`, `.7z`, `.png`, `.jpg`, `.webp`, `.pdf`, `.woff2`,
`.mp4`; probed on the live site 2026-12-10), so the files are published as `<name>.parquet.zip`
(`BAZAAR_FILE_EXT`): plain Parquet, named so Pages leaves the bytes alone.
