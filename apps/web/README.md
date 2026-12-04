# `@tibia-true-face/web`

React + Vite SPA. Run `bun run site:data` from the repo root first to generate `public/data/`.

- `src/data`: catalog loading, character store (localStorage `ttf.characters.v2`, migrates v1), lookups
- `src/components/CategoryPanel.tsx`: the searchable checklist used for viewing and editing every category
- `src/lib/importers.ts`: tibia.com achievements page parser and name-list matcher
- `src/lib/share.ts`: share links (deflated character in the URL fragment)
