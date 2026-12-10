/**
 * Tibia100's Cloudflare Worker.
 *
 * `/api/v1.0/...`: lets the site call observer.tibia.com from the browser. Observer sends no CORS
 * headers, so the site sends its calls here and this Worker forwards them. It forwards only the
 * endpoints the site knows (OBSERVER_ENDPOINTS), only for the site's origins, and keeps nothing
 * about the user: the bearer token passes through and is never stored or logged. What Observer
 * says about the worlds (events, raids, mini world changes) goes to the world log.
 *
 * `/server-save/latest`, `/server-save/<YYYY-MM-DD>`: boot times the cron records (./serverSave).
 * `/boosted/history`: every boosted creature and boss the cron has recorded (./boosted).
 * `/spawns/kills/<World>`: the day the world last killed each world-spawning creature (./spawnKills).
 * The world log (./worldLog): from the answers it forwards, the proxy keeps what Observer says
 * about the worlds (events, raids, mini world changes) and nothing about who asked. It goes back out:
 *  - merged into `/Account/allNotifications?worlds=A,B`: the account's own answer plus what other
 *    players' polls saw today on those worlds (their rules, their explored regions);
 *  - `/api/v1.0/Shared/allNotifications?worlds=A,B`: the same without an account (no token);
 *  - `/api/v1.0/Shared/allNotificationsLog?from=&to=[&world=]`: the log's days, for history.
 */
import { OBSERVER_API_VERSION, OBSERVER_ENDPOINTS } from '@tibia100/tibia-observer'
import { readHistory, recordBoosted } from './boosted'
import { readKills, recordSpawnKills, worldKills } from './spawnKills'
import { currentDate, readCycle, serverSaveBusy, tick, type ServerSaveEnv } from './serverSave'
import { factsOf, isLogged, mergeShared, parseRange, parseWorlds, prune, readLog, record, sharedToday, worldsIn, type WorldLogEnv } from './worldLog'

const UPSTREAM = 'https://observer.tibia.com'
const PREFIX = `/api/v${OBSERVER_API_VERSION}`
const MAX_BODY = 64 * 1024
const USER_AGENT = 'Tibia100-observer-proxy/1.0'

export type Env = ServerSaveEnv & WorldLogEnv & { ALLOWED_ORIGINS?: string }

/** One matcher per known endpoint: method + path with `{param}` as one path segment. */
const ROUTES = Object.values(OBSERVER_ENDPOINTS).map((ep) => ({
  method: ep.method,
  pattern: new RegExp(`^${PREFIX}${ep.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\w+\\?\}/g, '[^/]+')}$`, 'i'),
}))

export function isAllowedRoute(method: string, pathname: string): boolean {
  return ROUTES.some((r) => r.method === method && r.pattern.test(pathname))
}

export function isAllowedOrigin(origin: string | null, env: Env): boolean {
  if (!origin) return false
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true
  return (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .includes(origin)
}

function cors(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, accept',
    'access-control-max-age': '86400',
    vary: 'Origin',
  }
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Public, read-only: any origin may read the boosted history. */
async function boostedHistory(request: Request, env: Env): Promise<Response> {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET' } })
  if (request.method !== 'GET') return json(405, { error: 'GET only' }, headers)
  return json(200, await readHistory(env), headers)
}

/** Public, read-only: any origin may read the spawn kill days. */
async function spawnKills(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=600' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET' } })
  if (request.method !== 'GET') return json(405, { error: 'GET only' }, headers)
  const world = decodeURIComponent(url.pathname.slice('/spawns/kills/'.length))
  if (!/^[A-Z][a-z]+$/.test(world)) return json(404, { error: 'unknown world' }, headers)
  return json(200, worldKills(await readKills(env), world), headers)
}

/** Public, read-only: any origin may read boot times. */
async function serverSave(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET' } })
  if (request.method !== 'GET') return json(405, { error: 'GET only' }, headers)
  const name = url.pathname.slice('/server-save/'.length)
  let date: string
  if (name === 'latest') date = currentDate(new Date())
  else if (DATE.test(name)) date = name
  else return json(404, { error: 'unknown path' }, headers)
  let cycle = await readCycle(env, date)
  // Before today's first tick wrote anything, `latest` is still yesterday's cycle.
  if (!cycle && name === 'latest') cycle = await readCycle(env, new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10))
  return cycle ? json(200, cycle, headers) : json(404, { error: 'no cycle recorded' }, headers)
}

const SHARED = `${PREFIX}/shared/`

/**
 * Public, read-only: any origin may read the shared answer and the log. The reads behind them are
 * cached per world in the isolate (./worldLog). Each URL is also put in the edge cache, which only
 * works on a custom domain: on workers.dev the Cache API does nothing.
 */
async function shared(request: Request, url: URL, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET' } })
  if (request.method !== 'GET') return json(405, { error: 'GET only' }, headers)
  const name = url.pathname.slice(SHARED.length).toLowerCase()
  if (name !== 'allnotifications' && name !== 'allnotificationslog') return json(404, { error: 'unknown endpoint' }, headers)
  const edge = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
  const hit = await edge?.match(request.url)
  if (hit) return hit
  let res: Response
  if (name === 'allnotifications') {
    const today = await sharedToday(env, parseWorlds(url.searchParams.get('worlds')), new Date())
    res = json(200, today, headers)
  } else {
    const range = parseRange(url)
    if (typeof range === 'string') return json(400, { error: range }, headers)
    res = json(200, { entries: await readLog(env, range.from, range.to, range.world) }, headers)
  }
  if (edge) {
    const put = edge.put(request.url, res.clone())
    if (ctx) ctx.waitUntil(put)
    else await put
  }
  return res
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const log = (tag: string, job: Promise<string>) =>
      job.then(
        (msg) => console.log(`[${tag}] ${msg}`),
        (err: unknown) => console.error(`[${tag}] ${err instanceof Error ? err.message : String(err)}`),
      )
    // Around server save the world-detail checks need most of the 50 subrequests; spawn kills can wait.
    const spawnKills = serverSaveBusy(new Date()) ? Promise.resolve('paused for server save') : recordSpawnKills(env)
    const now = new Date()
    const jobs = [log('server-save', tick(env)), log('boosted', recordBoosted(env)), log('spawn-kills', spawnKills)]
    // Once a day, at the window's first tick.
    if (now.getUTCHours() === 7 && now.getUTCMinutes() === 0) jobs.push(log('world-log', prune(env, now)))
    ctx.waitUntil(Promise.all(jobs))
  },

  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('origin')

    if (url.pathname === '/' || url.pathname === '/health') return json(200, { ok: true })
    if (url.pathname.startsWith('/server-save/')) return serverSave(request, url, env)
    if (url.pathname === '/boosted/history') return boostedHistory(request, env)
    if (url.pathname.startsWith('/spawns/kills/')) return spawnKills(request, url, env)
    if (url.pathname.toLowerCase().startsWith(SHARED)) return shared(request, url, env, ctx)
    if (!isAllowedOrigin(origin, env)) return json(403, { error: 'origin not allowed' })
    const headers = cors(origin!)

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (!isAllowedRoute(request.method, url.pathname)) return json(404, { error: 'unknown endpoint' }, headers)

    // Observer's Cloudflare challenges requests unless they carry a User-Agent *and* accept-encoding
    // (Workers send neither by default). The Worker runtime decompresses the answer for us.
    const forward = new Headers({ accept: 'application/json', 'accept-encoding': 'gzip', 'user-agent': USER_AGENT })
    const auth = request.headers.get('authorization')
    if (auth) forward.set('authorization', auth)
    let body: string | undefined
    if (request.method === 'POST') {
      body = await request.text()
      if (body.length > MAX_BODY) return json(413, { error: 'body too large' }, headers)
      forward.set('content-type', request.headers.get('content-type') ?? 'application/json')
    }

    // Today's log for the asked worlds, read while Observer answers (the merge below reuses it).
    const askedWorlds = parseWorlds(url.searchParams.get('worlds'))
    if (request.method === 'GET' && env.WORLD_LOG && url.pathname.toLowerCase() === `${PREFIX}/account/allnotifications`.toLowerCase())
      sharedToday(env, askedWorlds, new Date()).catch(() => {})

    let upstream: Response
    try {
      // `worlds` is ours (which worlds to merge the log's raids and changes for), not Observer's.
      const query = new URLSearchParams(url.search)
      query.delete('worlds')
      const search = query.size ? `?${query}` : ''
      upstream = await fetch(`${UPSTREAM}${url.pathname}${search}`, { method: request.method, headers: forward, body })
    } catch {
      return json(502, { error: 'observer.tibia.com unreachable' }, headers)
    }
    const out = new Headers(headers)
    const type = upstream.headers.get('content-type')
    if (type) out.set('content-type', type)
    // Lets the site tell a Cloudflare challenge on Observer apart from a real API error.
    const challenge = upstream.headers.get('cf-mitigated')
    if (challenge) out.set('x-upstream-cf-mitigated', challenge)
    out.set('access-control-expose-headers', 'x-upstream-cf-mitigated')
    const path = url.pathname.slice(PREFIX.length)
    if (request.method === 'GET' && upstream.ok && env.WORLD_LOG && isLogged(path)) {
      const text = await upstream.text()
      let answer: unknown
      try {
        answer = JSON.parse(text)
      } catch {
        return new Response(text, { status: upstream.status, headers: out })
      }
      // Kept from Observer's own answer, before anything is merged in.
      const keep = record(env, factsOf(path, answer), new Date()).catch((err: unknown) =>
        console.error(`[world-log] ${err instanceof Error ? err.message : String(err)}`),
      )
      if (ctx) ctx.waitUntil(keep)
      else await keep
      if (path.toLowerCase() !== '/account/allnotifications' || !answer || typeof answer !== 'object') return new Response(text, { status: upstream.status, headers: out })
      try {
        const own = answer as Record<string, unknown>
        const worlds = parseWorlds([...askedWorlds, ...worldsIn(own)].join(','))
        const merged = mergeShared(own, await sharedToday(env, worlds, new Date()))
        out.set('content-type', 'application/json')
        return new Response(JSON.stringify(merged), { status: upstream.status, headers: out })
      } catch (err) {
        console.error(`[world-log] merge: ${err instanceof Error ? err.message : String(err)}`)
        return new Response(text, { status: upstream.status, headers: out })
      }
    }
    return new Response(upstream.body, { status: upstream.status, headers: out })
  },
}
