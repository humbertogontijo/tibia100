# 6. A source read in more than one place gets its own package

Date: 2026-12-10 · Status: accepted (amends [0002](0002-package-boundaries.md))

## Context

The site, the Worker and the scrapers read the same outside sources: the Worker and the site each
had their own copy of TibiaData's boosted lists; the kill statistics were read by the yearly build
and, once the Worker stopped recording them, by the site. Each copy knew the source's URLs and
answer format, so moving to another source meant finding them all.

## Decision

- An outside source read by more than one of **the site, the Worker, a scraper** lives in
  `packages/<source>` (`@tibia100/<source>`): where it is, how its answers read, and fetch helpers
  that take the caller's `get` (each brings its own headers and timeouts). Browser-safe: no Node APIs,
  so the same code runs in the site, the Worker and Bun.
- When a source can be swapped, the package puts it behind an interface (`KillStatsSource`).
- `scrapers/<source>` stays the job that reads a source into `data/`. It imports the source package;
  when that package has the name, the scraper is `@tibia100/<source>-scraper`.
- A source only one place reads stays there (TibiaWiki, tibia.com's bazaar, Crystal Server: scrapers only).
- The site may depend on source packages, as well as `shared`; still never on a scraper (0002).

Today: `tibia-observer` (site, Worker), `tibiadata` (site, Worker), `kill-stats` (site, `scrapers/kill-stats`),
`tibiamaps`, TibiaMaps' map images (site, `scrapers/tibiamaps`, `packages/subareas`).

## Consequences

Changing a source, or its answer format, is one package. A scraper and the site can't disagree on how
a source reads. Source packages hold no build logic: the yearly kill-stats build is in its scraper.
