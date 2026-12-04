# Tibia True Face

Static character **compare + rarity** — no database, no auth, no Coolify.

| Path | Role |
|------|------|
| [`apps/web`](apps/web) | React + Vite SPA (characters in `localStorage`) |
| [`packages/bazaar-data`](packages/bazaar-data) | TypeScript bazaar sync → rarity stats |
| [`data/stats`](data/stats) | `rarity.json.gz` (committed) |
| [`data/wiki`](data/wiki) | `catalog-lite.json` (committed) |
| [`scrapers/tibia-wiki`](scrapers/tibia-wiki) | Rebuild wiki catalog |

**Live:** https://humbertogontijo.github.io/tibia-true-face/

Hosted on **GitHub Pages** (`.github/workflows/pages.yml`).

## Develop

```bash
bun install
bun run wiki:export
mkdir -p apps/web/public/data/stats apps/web/public/data/wiki
cp data/stats/rarity.json.gz apps/web/public/data/stats/
cp data/manifest.json apps/web/public/data/stats/manifest.json
cp data/wiki/catalog-lite.json apps/web/public/data/wiki/
bun run dev
```

## Data jobs

```bash
bun run bazaar:sync          # later / CI
bun run bazaar:rebuild-stats
bun run wiki:build && bun run wiki:export
```
