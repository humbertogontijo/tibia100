/**
 * Minimal browser client for observer.tibia.com.
 *
 * observer.tibia.com sends no CORS headers, so this only works where cross-origin requests are
 * allowed: the Worker proxy (or Bun/Node).
 */
import { OBSERVER_API_VERSION, OBSERVER_CLIENT_VERSION, OBSERVER_ENDPOINTS, type ObserverEndpointKey } from './endpoints'
import type {
  Area,
  BoostedCreatureResponse,
  ExploredAreaData,
  LoginAccessTokenData,
  LoginResult,
  ObserverEndpointContracts,
  ObserverEndpointResponse,
} from './types'

export const OBSERVER_API_BASE = `https://observer.tibia.com/api/v${OBSERVER_API_VERSION}` as const

/** Sent as `deviceIdentification` on login; shows up wherever the account lists connected devices. */
export const OBSERVER_DEVICE_ID = 'Tibia100'

export class ObserverHttpError extends Error {
  constructor(
    readonly status: number,
    readonly label: string,
    readonly body: string,
  ) {
    const cf = /just a moment|cloudflare|cf-ray/i.test(body) ? ' (Cloudflare challenge)' : ''
    super(`Observer ${label} failed: HTTP ${status}${cf}`)
  }
  /** Observer (or its edge) rejected the bearer: treat as “link again”. */
  get unauthorized() {
    return this.status === 401 || this.status === 403
  }
}

type Params<K extends ObserverEndpointKey> = ObserverEndpointContracts[K] extends { pathParams: infer P } ? P : never
type Query<K extends ObserverEndpointKey> = ObserverEndpointContracts[K] extends { query: infer Q } ? Q : never
type Body<K extends ObserverEndpointKey> = ObserverEndpointContracts[K] extends { request: infer R } ? R : never

/** What the client needs of `fetch`: a call. (Runtimes add members, e.g. Bun's `preconnect`.) */
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export type CallOptions<K extends ObserverEndpointKey> = {
  bearerToken?: string
  pathParams?: Params<K>
  query?: Query<K>
  body?: Body<K>
  timeoutMs?: number
  fetchImpl?: FetchLike
}

export function observerUrl(path: string, pathParams?: Record<string, string>, query?: Record<string, unknown>): string {
  const filled = path.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = pathParams?.[k]
    if (v == null) throw new Error(`Observer path param "${k}" missing for ${path}`)
    return encodeURIComponent(v)
  })
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(v) ? v : [v]) if (item != null) qs.append(k, String(item))
  }
  const q = qs.toString()
  return `${OBSERVER_API_BASE}${filled}${q ? `?${q}` : ''}`
}

/** Call one endpoint from {@link OBSERVER_ENDPOINTS}; parses JSON (empty body → `undefined`). */
export async function observerCall<K extends ObserverEndpointKey>(
  key: K,
  options: CallOptions<K> = {},
): Promise<ObserverEndpointResponse<K>> {
  const ep = OBSERVER_ENDPOINTS[key]
  const url = observerUrl(
    ep.path,
    options.pathParams as Record<string, string> | undefined,
    options.query as Record<string, unknown> | undefined,
  )
  const headers: Record<string, string> = { accept: 'application/json' }
  if (ep.auth) {
    if (!options.bearerToken) throw new Error(`Observer ${key} needs a bearer token`)
    headers.authorization = `Bearer ${options.bearerToken}`
  }
  const hasBody = ep.method === 'POST' && options.body != null
  if (hasBody) headers['content-type'] = 'application/json'
  const res = await (options.fetchImpl ?? fetch)(url, {
    method: ep.method,
    headers,
    body: hasBody ? JSON.stringify(options.body) : undefined,
    credentials: 'omit',
    signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
  })
  const text = await res.text()
  if (!res.ok) throw new ObserverHttpError(res.status, ep.path, text.replace(/\s+/g, ' ').slice(0, 200))
  if (!text.trim()) return undefined as ObserverEndpointResponse<K>
  try {
    return JSON.parse(text) as ObserverEndpointResponse<K>
  } catch {
    throw new ObserverHttpError(res.status, `${ep.path} (invalid JSON)`, text.slice(0, 200))
  }
}

export function normalizeAppToken(value: string): string {
  const token = value.trim().toLowerCase()
  if (!/^[0-9a-z]{5}$/.test(token)) throw new Error('The App Token is 5 letters or digits, as shown on tibia.com.')
  return token
}

export async function loginWithAppToken(
  appToken: string,
  options: { additionalTokens?: string[]; fetchImpl?: FetchLike } = {},
): Promise<LoginResult> {
  const body: LoginAccessTokenData = {
    clientVersion: OBSERVER_CLIENT_VERSION,
    accessToken: normalizeAppToken(appToken),
    deviceIdentification: OBSERVER_DEVICE_ID,
    additionalAccessTokens: (options.additionalTokens ?? []).map(normalizeAppToken),
  }
  return observerCall('accountLoginWithAccessToken', { body, fetchImpl: options.fetchImpl })
}

const LOGIN_MESSAGES: Record<string, string> = {
  invalidAccessToken: 'That App Token was not accepted. Create a new one on tibia.com and try again.',
  tokenExpired: 'That App Token has expired. Create a new one on tibia.com and try again.',
  additionalAccessTokensRequired:
    'Tibia asks for App Tokens of the other accounts linked to this one. Unlink them in the Observer app first, or link them here too.',
  accountAlreadyLinked: 'That account is already linked.',
  tooManyAccountsLinked: 'Observer allows at most 3 linked accounts.',
  accountAlreadyLinkedToOtherApp: 'That account is linked to another Observer app.',
}

export function loginStatusMessage(status: string): string {
  return LOGIN_MESSAGES[status] ?? `Observer answered "${status}".`
}

// ---- tolerant parsers for shapes the app's models leave loose ----------------------------

const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

function asArea(raw: unknown): Area | null {
  if (typeof raw === 'number' || typeof raw === 'string') {
    const areaId = num(raw)
    return areaId == null ? null : { areaId, name: String(areaId) }
  }
  if (!isRecord(raw)) return null
  const areaId = num(raw.areaId) ?? num(raw.id) ?? num(raw.regionId)
  if (areaId == null) return null
  return { areaId, name: str(raw.name) ?? str(raw.areaName) ?? String(areaId) }
}

function unwrapArray(raw: unknown, keys: string[]): unknown[] {
  if (Array.isArray(raw)) return raw
  if (!isRecord(raw)) return []
  for (const k of keys) if (Array.isArray(raw[k])) return raw[k] as unknown[]
  return []
}

export function parseAreaData(raw: unknown): Area[] {
  return unwrapArray(raw, ['areas', 'regions', 'items']).flatMap((a) => asArea(a) ?? [])
}

export function parseExploredAreas(raw: unknown): ExploredAreaData[] {
  return unwrapArray(raw, ['exploredAreas', 'worlds', 'items']).flatMap((item) => {
    if (!isRecord(item)) return []
    const world = str(item.world) ?? str(item.worldName) ?? str(item.name)
    if (!world) return []
    const areas = unwrapArray(item.exploredAreas ?? item.areas ?? item.regions ?? item.regionIds, [])
    return [{ world, exploredAreas: areas.flatMap((a) => asArea(a) ?? []) }]
  })
}

export function parseBoosted(raw: unknown): BoostedCreatureResponse {
  const one = (v: unknown) => (isRecord(v) && str(v.name) ? { name: str(v.name)!, fileName: str(v.fileName) ?? '' } : null)
  return isRecord(raw)
    ? { boostedCreature: one(raw.boostedCreature), boostedBoss: one(raw.boostedBoss) }
    : { boostedCreature: null, boostedBoss: null }
}
