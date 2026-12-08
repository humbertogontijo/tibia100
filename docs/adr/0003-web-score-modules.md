# 3. Score, progress, titles and planner are separate modules

Date: 2026-12-08 · Status: accepted

## Context

`apps/web/src/lib/completion.ts` held the score, the planner and the title proofs (about 1,000
lines). The score needs the titles a character's data proves, and the title proofs need the same
per-entry facts the score uses, so splitting it naively makes an import cycle.

## Decision

Four modules, each depending only on those before it:

1. `progress.ts`: what a character holds of single entries (bestiary done, boss step, outfit items)
   and the points that adds up to.
2. `titles.ts`: title names and the titles the character's data proves.
3. `completion.ts`: the score (maxima, the character's parts, percentiles, labels).
4. `planner.ts`: what to do next, and hunting areas.

The game's rules themselves (points per difficulty, the score formula) stay in
`@tibia100/shared/completion`, which the data pipeline also uses.
