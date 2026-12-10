#!/usr/bin/env bun
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  acquireBuildLock,
  DEFAULT_SITE_OUT,
  SITE_DATA_STAGES,
  type SiteDataStage,
  stageFingerprints,
  staleStages,
  writeStageStamp,
} from './site/lock.ts'

function readFlag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name)
  if (i === -1) return undefined
  return argv[i + 1]
}

/**
 * Build the stale stages of the site data (see `lock.ts`). `--force` builds every stage; `--stage
 * world|bazaar` builds only that one (if stale, or always with `--force`). `--fingerprint` prints
 * the stages' input fingerprints as one cache key and builds nothing (the workflows' cache key).
 */
async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2)
  if (args.includes('--fingerprint')) {
    const fps = stageFingerprints()
    console.log(SITE_DATA_STAGES.map((s) => `${s}-${fps[s].slice(0, 16)}`).join('-'))
    return 0
  }
  const outDir = readFlag(args, '--out') ?? DEFAULT_SITE_OUT
  const force = args.includes('--force')
  const only = readFlag(args, '--stage') as SiteDataStage | undefined
  if (only && !SITE_DATA_STAGES.includes(only)) {
    console.error(`Unknown stage ${only}; one of ${SITE_DATA_STAGES.join(', ')}`)
    return 2
  }
  const wanted = (fps = stageFingerprints()) =>
    (force ? SITE_DATA_STAGES : staleStages(outDir, fps)).filter((s) => !only || s === only)

  if (!wanted().length) {
    console.log(JSON.stringify({ outDir, skipped: true, reason: 'up-to-date' }, null, 2))
    return 0
  }
  let waited = false
  const release = await acquireBuildLock(outDir, {
    onWait: (holder) => {
      waited = true
      console.error(`[site-data] another process (pid ${holder}) is building ${outDir}, waiting…`)
    },
  })
  try {
    // Taken before building: an input changed mid-build leaves the stage stale for the next run.
    const fps = stageFingerprints()
    const stages = wanted(fps)
    if (!stages.length) {
      console.log(
        JSON.stringify({ outDir, skipped: true, reason: waited ? 'built-by-other' : 'up-to-date' }, null, 2),
      )
      return 0
    }
    // The single stamp builds wrote before the stages.
    rmSync(join(outDir, '.inputs'), { force: true })
    const { buildSiteData, buildWorldData } = await import('./site/index.ts')
    const result: Record<string, unknown> = { outDir, stages }
    for (const stage of stages) {
      const t0 = performance.now()
      if (stage === 'world') buildWorldData({ outDir })
      else {
        // Day files written with an older mapping are rewritten first; fingerprint them as rewritten
        // so the next run doesn't build again for that alone.
        const { ensureDerived } = await import('@tibia100/tibia-bazaar/store')
        if ((await ensureDerived()).length) fps.bazaar = stageFingerprints().bazaar
        Object.assign(result, await buildSiteData({ outDir }))
      }
      writeStageStamp(outDir, stage, fps[stage])
      result[`${stage}Seconds`] = Math.round((performance.now() - t0) / 100) / 10
    }
    console.log(JSON.stringify(result, null, 2))
    return 0
  } finally {
    release()
  }
}

const code = await main(process.argv)
process.exit(code)
