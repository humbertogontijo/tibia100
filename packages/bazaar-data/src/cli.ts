#!/usr/bin/env bun
import { updateCreatureImages } from './creature_images.ts'
import { migrateParquet } from './migrate_parquet.ts'
import { repairAllFacts } from './repair.ts'
import { buildSiteData } from './site.ts'
import { rebuildRarityStats } from './stats.ts'
import { saveState } from './store.ts'
import { sync } from './sync.ts'

function printHelp(): void {
  console.log(`Usage: bun run src/cli.ts <command> [options]

Commands:
  sync              Fetch missing matured auctions and rebuild stats
  rebuild-stats     Rebuild rarity stats from local facts only
  migrate-parquet   Convert auctions.parquet partitions to auctions.jsonl.gz
  repair            Clean facts written by the old caption parser (idempotent; --dry-run)
  creature-images   Refresh data/wiki/creature-images.json from TibiaData v5
  build-site        Write the web app's data bundle (default: apps/web/public/data; --out DIR)

Sync options:
  --floor-date YYYY-MM-DD
  --max-pages N
  --max-details N
  --stop-after-known N   (default 75)
  --flush-every N        (default 25; 0 = end only)
`)
}

function readFlag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name)
  if (i === -1) return undefined
  return argv[i + 1]
}

function readIntFlag(argv: string[], name: string): number | undefined {
  const raw = readFlag(argv, name)
  if (raw === undefined) return undefined
  return Number(raw)
}

async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2)
  const cmd = args[0]
  if (!cmd || cmd === '-h' || cmd === '--help') {
    printHelp()
    return cmd ? 0 : 1
  }

  if (cmd === 'sync') {
    const result = await sync({
      floorDate: readFlag(args, '--floor-date') ?? null,
      maxPages: readIntFlag(args, '--max-pages') ?? null,
      maxDetails: readIntFlag(args, '--max-details') ?? null,
      stopAfterKnown: readIntFlag(args, '--stop-after-known') ?? 75,
      flushEvery: readIntFlag(args, '--flush-every') ?? 25,
    })
    console.log(JSON.stringify(result, null, 2))
    return 0
  }

  if (cmd === 'creature-images') {
    const r = await updateCreatureImages()
    console.log(JSON.stringify({ matched: r.matched, total: r.total, unmatched: r.unmatched }, null, 2))
    return 0
  }

  if (cmd === 'rebuild-stats') {
    const rebuilt = rebuildRarityStats()
    saveState({
      known_auction_ids: rebuilt.known_auction_ids,
      max_end_date: rebuilt.max_end,
      min_end_date: rebuilt.min_end,
      population_n: rebuilt.population_n,
    })
    console.log(
      JSON.stringify(
        {
          population_n: rebuilt.population_n,
          min_end: rebuilt.min_end,
          max_end: rebuilt.max_end,
          rarity_rows: rebuilt.rarity_rows,
        },
        null,
        2,
      ),
    )
    return 0
  }

  if (cmd === 'repair') {
    const dryRun = args.includes('--dry-run')
    const report = repairAllFacts({ dryRun })
    const unmatched = [...report.unmatchedAchievements.entries()].sort((a, b) => b[1] - a[1])
    console.log(
      JSON.stringify(
        {
          dry_run: dryRun,
          facts: report.facts,
          changed: report.changed,
          unknown_by_metric: report.unknownByMetric,
          unmatched_achievements: unmatched.length,
          unmatched_top: unmatched.slice(0, 15),
        },
        null,
        2,
      ),
    )
    if (!dryRun) rebuildRarityStats()
    return 0
  }

  if (cmd === 'build-site') {
    const result = buildSiteData({ outDir: readFlag(args, '--out') })
    console.log(JSON.stringify(result, null, 2))
    return 0
  }

  if (cmd === 'migrate-parquet') {
    const result = await migrateParquet()
    console.log(JSON.stringify(result, null, 2))
    return 0
  }

  console.error(`Unknown command: ${cmd}`)
  printHelp()
  return 1
}

const code = await main(process.argv)
process.exit(code)