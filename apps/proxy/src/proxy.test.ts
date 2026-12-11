import { describe, expect, test } from 'bun:test'
import type { ProxyVersion } from '@tibia100/tibia-observer'
import worker, { type Env } from './index'
import { isAllowedOrigin, isAllowedRoute } from './proxy'

const env: Env = { ALLOWED_ORIGINS: 'https://humbertogontijo.github.io' }

describe('routes', () => {
  test('known endpoints pass, others do not', () => {
    expect(isAllowedRoute('GET', '/api/v1.0/Status')).toBe(true)
    expect(isAllowedRoute('GET', '/api/v1.0/Account/allNotifications')).toBe(true)
    expect(isAllowedRoute('POST', '/api/v1.0/Account/LoginWithAccessToken')).toBe(true)
    expect(isAllowedRoute('GET', '/api/v1.0/House/TownsOfWorld/Mont%20Real')).toBe(true)
    expect(isAllowedRoute('POST', '/api/v1.0/Status')).toBe(false)
    expect(isAllowedRoute('GET', '/api/v1.0/House/TownsOfWorld/a/b')).toBe(false)
    expect(isAllowedRoute('GET', '/admin')).toBe(false)
  })
})

describe('origins', () => {
  test('site and localhost only', () => {
    expect(isAllowedOrigin('https://humbertogontijo.github.io', env)).toBe(true)
    expect(isAllowedOrigin('http://localhost:5173', env)).toBe(true)
    expect(isAllowedOrigin('https://evil.example', env)).toBe(false)
    expect(isAllowedOrigin(null, env)).toBe(false)
  })

  test('rejects other origins before calling Observer', async () => {
    const res = await worker.fetch(new Request('https://w/api/v1.0/Status', { headers: { origin: 'https://evil.example' } }), env)
    expect(res.status).toBe(403)
  })

  test('preflight answers with CORS headers', async () => {
    const res = await worker.fetch(
      new Request('https://w/api/v1.0/Status', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173' } }),
      env,
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
  })
})

describe('rate limit', () => {
  const limited = (success: boolean) => ({ ...env, RATE_LIMITER: { limit: async () => ({ success }) } as RateLimit })
  const req = () => new Request('https://w/api/v1.0/Status', { headers: { origin: 'https://evil.example', 'cf-connecting-ip': '203.0.113.7' } })

  test('a client over its rate gets 429, readable from any origin', async () => {
    const res = await worker.fetch(req(), limited(false))
    expect(res.status).toBe(429)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })

  test('under its rate the request goes on as usual', async () => {
    expect((await worker.fetch(req(), limited(true))).status).toBe(403)
  })

  test('health is never limited', async () => {
    expect((await worker.fetch(new Request('https://w/health', { headers: { 'cf-connecting-ip': '203.0.113.7' } }), limited(false))).status).toBe(200)
  })
})

describe('version', () => {
  const read = async (e: Env) => {
    const res = await worker.fetch(new Request('https://w/version', { headers: { origin: 'https://anything.example' } }), e)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    return (await res.json()) as ProxyVersion
  }
  const commit = 'a'.repeat(40)

  test('a workflow deploy names its commit and its run', async () => {
    const v = await read({ ...env, COMMIT: commit, DEPLOY_RUN: '123' })
    expect(v.service).toBe('tibia100-observer-proxy')
    expect(v.commit).toBe(commit)
    expect(v.source).toBe(`https://github.com/humbertogontijo/tibia100/tree/${commit}/apps/proxy`)
    expect(v.deploy).toBe('https://github.com/humbertogontijo/tibia100/actions/runs/123')
  })

  test('a deploy by hand claims no commit', async () => {
    const v = await read(env)
    expect(v.commit).toBeNull()
    expect(v.deploy).toBeNull()
    expect((await read({ ...env, COMMIT: 'main; rm', DEPLOY_RUN: '1' })).commit).toBeNull()
  })

  test('is never limited', async () => {
    const limited = { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } as RateLimit }
    expect((await worker.fetch(new Request('https://w/version', { headers: { 'cf-connecting-ip': '203.0.113.7' } }), limited)).status).toBe(200)
  })
})
