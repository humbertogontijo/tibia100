# 2. Package boundaries

Date: 2026-12-08 · Status: accepted, amended by [0006](0006-shared-sources-in-packages.md) (`game-ids` and
`bazaar-data` have since become `scrapers/*` writing into `data/`, and `packages/site-data`)

## Context

`packages/shared` had become a mix of what both sides need and TibiaWiki scraper internals (achievement
slugs, quest links, wiki markup), plus a dead "wiki picks" / bazaar-item chain carried over from an
earlier design. Packages also reached into each other with relative paths
(`../../../scrapers/tibia-wiki/generated/...`, `../../shared/src/completion.ts`).

## Decision

- **`@tibia100/shared`**: only what the data pipeline *and* the site use: the site data contract
  (`siteData`), the score rules (`completion`), creature slugs (`creatureSlug`) and event windows
  (`events`). Nothing tied to one producer.
- **`@tibia100/tibia-wiki`**: everything about reading TibiaWiki, including its row types
  (`./types`) and the helpers only its build uses.
- **`@tibia100/game-ids`**: the generated id / spawn tables.
- Dependencies point one way: `shared` ← `tibia-wiki` ← `game-ids` ← `bazaar-data`; the web app
  depends on `shared` (and `tibia-observer`), never on a scraper at runtime.
- Workspaces import each other only through package names and their `exports`, declared in
  `package.json` — no relative paths into another package.

## Consequences

Each package's `package.json` tells what it depends on. Moving a file inside a package can't break
another package unless it is in that package's `exports`.
