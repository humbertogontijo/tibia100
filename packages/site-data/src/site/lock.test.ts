import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  acquireBuildLock,
  cleanStaleBuildDirs,
  LOCK_FILE,
  readLockHolder,
  siteDataFingerprint,
  type SiteDataStage,
  type StageInputs,
  stageFingerprints,
  staleStages,
  waitUntilUnlocked,
  writeStageStamp,
} from './lock.ts'

const temps: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'site-lock-test-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true })
})

/** Both stages over the same inputs, as the tests need. */
const both = (include: string[], exclude: string[] = []): Record<SiteDataStage, StageInputs> => ({
  world: { include },
  bazaar: { include, exclude },
})

describe('stage fingerprints & freshness', () => {
  test('a stage is fresh when its output and stamp match, and stale on input change', () => {
    const root = makeTempDir()
    const inputDir = join(root, 'inputs')
    const outDir = join(root, 'out')
    mkdirSync(inputDir, { recursive: true })
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(inputDir, 'a.json'), '{"v":1}')

    const fp1 = stageFingerprints(both([inputDir]), root)
    expect(staleStages(outDir, fp1)).toEqual(['world', 'bazaar'])

    writeStageStamp(outDir, 'bazaar', fp1.bazaar)
    // Still stale without the stage's output file.
    expect(staleStages(outDir, fp1)).toEqual(['world', 'bazaar'])

    writeFileSync(join(outDir, 'catalog.json'), '{}')
    expect(staleStages(outDir, fp1)).toEqual(['world'])

    writeFileSync(join(outDir, 'spawns.json'), '{}')
    writeStageStamp(outDir, 'world', fp1.world)
    expect(staleStages(outDir, fp1)).toEqual([])

    // Changing an input file invalidates the fingerprint.
    writeFileSync(join(inputDir, 'a.json'), '{"v":222}')
    const fp2 = stageFingerprints(both([inputDir]), root)
    expect(fp2.bazaar).not.toBe(fp1.bazaar)
    expect(staleStages(outDir, fp2)).toEqual(['world', 'bazaar'])
  })

  test("an excluded file changes only the stage that doesn't exclude it", () => {
    const root = makeTempDir()
    const inputDir = join(root, 'inputs')
    mkdirSync(inputDir, { recursive: true })
    writeFileSync(join(inputDir, 'shared.ts'), 'export const a = 1')
    writeFileSync(join(inputDir, 'map.ts'), 'export const b = 1')
    const inputs = both([inputDir], [join(inputDir, 'map.ts')])
    const fp1 = stageFingerprints(inputs, root)

    writeFileSync(join(inputDir, 'map.ts'), 'export const b = 22')
    const fp2 = stageFingerprints(inputs, root)
    expect(fp2.world).not.toBe(fp1.world)
    expect(fp2.bazaar).toBe(fp1.bazaar)
  })

  test('takes single files as inputs', () => {
    const root = makeTempDir()
    const file = join(root, 'one.json')
    writeFileSync(file, '{}')
    const fp1 = siteDataFingerprint({ include: [file] }, root)
    writeFileSync(file, '{"changed":true}')
    expect(siteDataFingerprint({ include: [file] }, root)).not.toBe(fp1)
  })

  test('ignores dotfiles and *.test.ts files', () => {
    const root = makeTempDir()
    const inputDir = join(root, 'inputs')
    mkdirSync(inputDir, { recursive: true })
    writeFileSync(join(inputDir, 'a.ts'), 'export const a = 1')
    const fp1 = siteDataFingerprint({ include: [inputDir] }, root)

    writeFileSync(join(inputDir, '.hidden'), 'ignored')
    writeFileSync(join(inputDir, 'a.test.ts'), 'ignored')
    expect(siteDataFingerprint({ include: [inputDir] }, root)).toBe(fp1)
  })
})

describe('acquireBuildLock & waitUntilUnlocked', () => {
  test('acquires and releases .building lock', async () => {
    const outDir = join(makeTempDir(), 'data')
    expect(readLockHolder(outDir)).toBeNull()

    const release = await acquireBuildLock(outDir, { pollMs: 20 })
    expect(readLockHolder(outDir)).toBe(process.pid)
    expect(existsSync(join(outDir, LOCK_FILE))).toBe(true)

    release()
    expect(readLockHolder(outDir)).toBeNull()
    expect(existsSync(join(outDir, LOCK_FILE))).toBe(false)
  })

  test('does NOT treat same-PID lock as stale (blocks until released)', async () => {
    const outDir = makeTempDir()
    const releaseFirst = await acquireBuildLock(outDir, { pollMs: 20 })
    const waitedHolders: number[] = []
    let secondAcquired = false

    const secondPromise = acquireBuildLock(outDir, {
      pollMs: 20,
      onWait: (holder) => waitedHolders.push(holder),
    }).then((rel) => {
      secondAcquired = true
      return rel
    })

    await Bun.sleep(70)
    expect(secondAcquired).toBe(false)
    expect(waitedHolders).toEqual([process.pid])

    releaseFirst()
    const releaseSecond = await secondPromise
    expect(secondAcquired).toBe(true)
    releaseSecond()
  })

  test('waiter skips work when holder finishes and stamps fresh output', async () => {
    const root = makeTempDir()
    const inputDir = join(root, 'inputs')
    const outDir = join(root, 'out')
    mkdirSync(inputDir, { recursive: true })
    writeFileSync(join(inputDir, 'data.json'), '{"ok":true}')

    const releaseFirst = await acquireBuildLock(outDir, { pollMs: 20 })
    const fps = stageFingerprints(both([inputDir]), root)

    // Simulate a second process waiting on the lock via waitUntilUnlocked
    const waitPromise = waitUntilUnlocked(outDir, { pollMs: 20 })
    await Bun.sleep(50)

    // First holder finishes writing bundle + stamp and releases lock
    writeFileSync(join(outDir, 'catalog.json'), '{}')
    writeFileSync(join(outDir, 'spawns.json'), '{}')
    writeStageStamp(outDir, 'world', fps.world)
    writeStageStamp(outDir, 'bazaar', fps.bazaar)
    releaseFirst()

    const waited = await waitPromise
    expect(waited).toBe(true)
    expect(staleStages(outDir, stageFingerprints(both([inputDir]), root))).toEqual([])
  })

  test('reclaims a stale lock left by a dead PID', async () => {
    const outDir = makeTempDir()
    // PID 999999 is not alive on macOS/Linux
    writeFileSync(join(outDir, LOCK_FILE), '999999\n')
    expect(readLockHolder(outDir)).toBeNull()

    const release = await acquireBuildLock(outDir, { pollMs: 20 })
    expect(readLockHolder(outDir)).toBe(process.pid)
    release()
  })

  test('waitUntilUnlocked stops promptly when aborted', async () => {
    const outDir = makeTempDir()
    const release = await acquireBuildLock(outDir, { pollMs: 20 })
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 40)

    const start = Date.now()
    const waited = await waitUntilUnlocked(outDir, { pollMs: 5_000, signal: ac.signal })
    expect(waited).toBe(true)
    expect(Date.now() - start).toBeLessThan(500)
    release()
  })
})

describe('cleanStaleBuildDirs', () => {
  test('removes .build-<deadPid>-* dirs and keeps live ones', () => {
    const outDir = makeTempDir()
    const deadDir = join(outDir, '.build-999999-1700000000000')
    const liveDir = join(outDir, `.build-${process.pid}-1700000000000`)
    const otherDir = join(outDir, 'auctions')
    mkdirSync(deadDir)
    mkdirSync(liveDir)
    mkdirSync(otherDir)

    const removed = cleanStaleBuildDirs(outDir)
    expect(removed).toBe(1)
    expect(existsSync(deadDir)).toBe(false)
    expect(existsSync(liveDir)).toBe(true)
    expect(existsSync(otherDir)).toBe(true)
  })
})
