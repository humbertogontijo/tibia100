import { describe, expect, test } from 'bun:test'
import { OBSERVER_REPOSITORY, PROXY_SERVICE } from '@tibia100/tibia-observer'
import { fetchProxyVersion, normalizeProxyUrl } from './proxy'

describe('normalizeProxyUrl', () => {
  test('keeps the origin of an https address', () => {
    expect(normalizeProxyUrl(' https://proxy.me.workers.dev/ ')).toBe('https://proxy.me.workers.dev')
    expect(normalizeProxyUrl('proxy.me.workers.dev/api/v1.0/Status?x=1')).toBe('https://proxy.me.workers.dev')
    expect(normalizeProxyUrl('http://localhost:8787')).toBe('http://localhost:8787')
  })

  test('refuses anything else', () => {
    expect(normalizeProxyUrl('')).toBeNull()
    expect(normalizeProxyUrl('http://proxy.me.workers.dev')).toBeNull()
    expect(normalizeProxyUrl('javascript://x')).toBeNull()
    expect(normalizeProxyUrl('https://user:pass@proxy.me.workers.dev')).toBeNull()
    expect(normalizeProxyUrl('not a url')).toBeNull()
  })
})

describe('fetchProxyVersion', () => {
  const answering = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
  const commit = 'b'.repeat(40)

  test('reads a proxy’s answer', async () => {
    const v = await fetchProxyVersion(
      'https://p',
      answering({ service: PROXY_SERVICE, commit, source: `${OBSERVER_REPOSITORY}/tree/${commit}/apps/proxy`, deploy: `${OBSERVER_REPOSITORY}/actions/runs/9` }),
    )
    expect(v?.commit).toBe(commit)
    expect(v?.deploy).toBe(`${OBSERVER_REPOSITORY}/actions/runs/9`)
  })

  test('something else at that address is not a proxy', async () => {
    expect(await fetchProxyVersion('https://p', answering({ ok: true }))).toBeNull()
    expect(await fetchProxyVersion('https://p', answering({ service: PROXY_SERVICE }, 500))).toBeNull()
  })

  test('links that leave the repository are dropped', async () => {
    const v = await fetchProxyVersion('https://p', answering({ service: PROXY_SERVICE, commit, source: 'https://evil.example/x', deploy: 'https://evil.example/y' }))
    expect(v?.source).toBe(`${OBSERVER_REPOSITORY}/tree/main/apps/proxy`)
    expect(v?.deploy).toBeNull()
  })
})
