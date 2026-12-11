import { describe, expect, test } from 'bun:test'
import worker, { type Env } from '../index'
import { isAllowedOrigin, isAllowedRoute } from './proxy'

const env = {
  ALLOWED_ORIGINS: 'https://humbertogontijo.github.io',
  SERVER_SAVE: {} as KVNamespace,
  SERVER_SAVE_STORE: {} as Env['SERVER_SAVE_STORE'],
}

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
