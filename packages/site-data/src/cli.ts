#!/usr/bin/env bun
import {
  acquireBuildLock,
  DEFAULT_SITE_OUT,
  isSiteDataFresh,
  siteDataFingerprint,
  writeSiteDataStamp,
} from './site/lock.ts'

function readFlag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name)
  if (i === -1) return undefined
  return argv[i + 1]
}

async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2)
  const outDir = readFlag(args, '--out') ?? DEFAULT_SITE_OUT
  const force = args.includes('--force')
  if (!force && isSiteDataFresh(outDir, siteDataFingerprint())) {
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
    const fp = siteDataFingerprint()
    if (!force && isSiteDataFresh(outDir, fp)) {
      console.log(
        JSON.stringify({ outDir, skipped: true, reason: waited ? 'built-by-other' : 'up-to-date' }, null, 2),
      )
      return 0
    }
    const { buildSiteData } = await import('./site/index.ts')
    const result = buildSiteData({ outDir })
    writeSiteDataStamp(outDir, fp)
    console.log(JSON.stringify(result, null, 2))
    return 0
  } finally {
    release()
  }
}

const code = await main(process.argv)
process.exit(code)
