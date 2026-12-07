#!/usr/bin/env bun
import { updateCreatureImages } from './creature_images.ts'
import { repairAllFacts } from './repair.ts'
import { buildSiteData } from './site.ts'
import { rebuildRarityStats } from './stats.ts'
import { loadState, saveState } from './store.ts'
import { refill } from './refill.ts'
import { sync } from './sync.ts'
import { fetchAuctionById } from './fetch.ts'
import { TibiaHttp } from './http_client.ts'
import { writeFacts } from './store.ts'

function printHelp(): void {
  console.log(`Usage: bun run src/cli.ts <command> [options]

Commands:
  sync              Ask tibia.com for every auction id from the newest down to the epoch
                    (skipping ids already settled), then rebuild stats. Safe to stop with Ctrl-C.
  refill            Upgrade stored facts that are incomplete (older format without the detail
                    sections, or lists a page failed to load) for ~1 request each, newest first;
                    later item pages are skipped. Takes --rate, --max-ids, --flush-every.
                    Don't run it alongside sync (same IP budget, same files).
  fetch ID [ID…]    Fetch these auctions now and store them (replacing what's stored); then run
                    rebuild-stats / build-site to see them. Doesn't touch the sync state.
                    --include-running also stores auctions that haven't ended (marked live, so
                    the sync fetches them again after they end; until then they count in stats).
  rebuild-stats     Rebuild rarity stats from local facts only
  repair            Clean facts written by the old caption parser and store achievement titles on
                    facts that only have ids (offline, idempotent; --dry-run)
  creature-images   Refresh data/wiki/creature-images.json from TibiaData v5
  build-site        Write the web app's data bundle (default: apps/web/public/data; --out DIR)

Sync options:
  --epoch ID         lowest auction id to scan down to (saved; default 1910000)
  --rate N           request ceiling per second (default 0.6; tibia.com allows ~0.65 per IP)
  --max-ids N        stop after asking for N ids
  --flush-every N    write facts + state every N auctions (default 100)
  --recheck-dead     ask again for ids recorded as dead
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
    const rate = readFlag(args, '--rate')
    const result = await sync({
      epoch: readIntFlag(args, '--epoch'),
      maxIds: readIntFlag(args, '--max-ids') ?? null,
      rate: rate === undefined ? undefined : Number(rate),
      flushEvery: readIntFlag(args, '--flush-every'),
      recheckDead: args.includes('--recheck-dead'),
    })
    console.log(JSON.stringify(result, null, 2))
    return 0
  }

  if (cmd === 'refill') {
    const rate = readFlag(args, '--rate')
    const result = await refill({
      maxIds: readIntFlag(args, '--max-ids') ?? null,
      rate: rate === undefined ? undefined : Number(rate),
      flushEvery: readIntFlag(args, '--flush-every'),
    })
    console.log(JSON.stringify(result, null, 2))
    return 0
  }

  if (cmd === 'fetch') {
    const includeRunning = args.includes('--include-running')
    const ids = args.slice(1).map(Number).filter((n) => Number.isInteger(n) && n > 0)
    if (!ids.length) {
      console.error('Usage: fetch ID [ID…]')
      return 2
    }
    const http = new TibiaHttp({})
    let failed = 0
    try {
      for (const id of ids) {
        const out = await fetchAuctionById(http, id, { includeRunning })
        if (out.kind === 'fact') {
          writeFacts([out.fact])
          const f = out.fact
          console.log(
            `[fetch] ${id}: ${f.character_name}${f.live ? ' (live, still running)' : ''} · ${f.achievement_ids.length ? `${f.achievement_ids.length} achievements` : 'no achievements on the page'} · ` +
              `${f.mount_ids.length} mounts${f.unknown_metrics?.length ? ` · unknown: ${f.unknown_metrics.join(', ')}` : ''}`,
          )
        } else {
          failed++
          console.log(`[fetch] ${id}: ${out.kind}, nothing stored`)
        }
      }
    } finally {
      await http.close()
    }
    return failed ? 1 : 0
  }

  if (cmd === 'creature-images') {
    const r = await updateCreatureImages()
    console.log(JSON.stringify({ matched: r.matched, total: r.total, unmatched: r.unmatched }, null, 2))
    return 0
  }

  if (cmd === 'rebuild-stats') {
    const rebuilt = rebuildRarityStats()
    saveState({
      ...loadState(),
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
          achievement_names_added: report.achievementNamesAdded,
          achievement_names_unmapped: report.achievementNamesUnmapped,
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


  console.error(`Unknown command: ${cmd}`)
  printHelp()
  return 1
}

const code = await main(process.argv)
process.exit(code)