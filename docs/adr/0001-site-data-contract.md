# 1. One definition of the site data bundle

Date: 2026-12-08 · Status: accepted

## Context

`packages/bazaar-data/src/site.ts` writes `apps/web/public/data` and the web app reads it. Both
sides kept their own copy of every shape (`SiteCatalog` and its entries, `BazaarSnapshot`,
`HolderFile`, `SpawnsFile`, shard hashing), held together by "must match" comments. They had already
drifted: the reader made fields optional "for older data files" that the writer always wrote.

## Decision

- `packages/shared/src/siteData.ts` (`@tibia100/shared/siteData`) is the only definition of the
  bundle: every file's shape, the shard functions, `METRICS` / `STEP_MAX`, `holderFileKey`. The
  builder and the site both import it.
- Data and code ship together (Pages builds the site with its data; `catalog.json` is revalidated on
  every load), so the reader takes the shapes as written: no fallbacks for files from older builders.
- The web's `Catalog` is `SiteCatalog` plus lookup indexes, built by one function, `indexCatalog`,
  which tests use too (`apps/web/src/data/catalog.fixtures.ts`).

## Consequences

Changing a field is a type error on whichever side wasn't updated. A refactor of the builder can be
checked by building the bundle before and after: it must come out byte-identical apart from
`generatedAt`.
