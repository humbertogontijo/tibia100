# 4. Every workspace is typechecked and tested in CI

Date: 2026-12-08 · Status: accepted

## Context

CI listed packages one by one and had fallen behind: the web app's, `shared`'s and the wiki scraper's
tests never ran, and several packages were never typechecked. The web app was also on a different
TypeScript than the rest.

## Decision

- Every workspace has a `typecheck` script and, when it has tests, a `test` script (`bun test src`).
- The root `bun run typecheck` / `bun run test` run them all (`bun run --filter '*'`); CI runs those,
  so a new workspace is covered by adding the scripts.
- The root `bun run lint` runs ESLint over the repo (`eslint.config.mjs`), and CI runs it too. A rule
  switched off on a line says why, after `--` on the same line or in a comment just above.
- One TypeScript version across the repo.
