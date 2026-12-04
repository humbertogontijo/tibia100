import { setTimeout as sleep } from 'node:timers/promises'

export const DEFAULT_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

type TibiaFetchInit = RequestInit & {
  /** Bun-specific per-request HTTP(S) proxy. */
  proxy?: string
}

function normalizeProxyUrl(raw: string): string {
  let url = raw.trim()
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    url = `http://${url}`
  }
  const lower = url.toLowerCase()
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
    throw new Error(`TIBIA_FETCH_PROXY must be http:// or https://. Got: ${raw.slice(0, 96)}`)
  }
  return url
}

function resolveProxy(explicit?: string): string | undefined {
  const raw =
    explicit?.trim() ||
    process.env.TIBIA_FETCH_PROXY?.trim() ||
    process.env.HTTPS_PROXY?.trim() ||
    process.env.https_proxy?.trim()
  if (!raw) return undefined
  return normalizeProxyUrl(raw)
}

export class TibiaHttp {
  readonly minDelayS: number
  readonly maxDelayS: number
  private lastRequest = 0
  private readonly proxy?: string
  private readonly timeoutMs: number

  constructor(options?: {
    minDelayS?: number
    maxDelayS?: number
    timeoutS?: number
    proxy?: string
  }) {
    this.minDelayS = options?.minDelayS ?? 1.25
    this.maxDelayS = options?.maxDelayS ?? 2.0
    this.timeoutMs = (options?.timeoutS ?? 30) * 1000
    this.proxy = resolveProxy(options?.proxy)
  }

  async close(): Promise<void> {
    /* stateless fetch */
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close()
  }

  private async pace(): Promise<void> {
    const elapsed = (performance.now() - this.lastRequest) / 1000
    const delay = this.minDelayS + Math.random() * (this.maxDelayS - this.minDelayS)
    if (elapsed < delay) {
      await sleep((delay - elapsed) * 1000)
    }
  }

  async getText(url: string, options?: { referer?: string }): Promise<string> {
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Upgrade-Insecure-Requests': '1',
    }
    if (options?.referer) headers.Referer = options.referer

    for (let attempt = 0; attempt < 8; attempt++) {
      await this.pace()
      this.lastRequest = performance.now()

      const init: TibiaFetchInit = {
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      }
      if (this.proxy) init.proxy = this.proxy

      const resp = await fetch(url, init)
      if (resp.status === 403 || resp.status === 429) {
        const sleepS = Math.min(300, 15 * 2 ** attempt)
        console.log(`[http] ${resp.status} on ${url}; backing off ${sleepS.toFixed(0)}s`)
        await sleep(sleepS * 1000)
        continue
      }
      if (!resp.ok) {
        throw new Error(`[http] ${resp.status} ${resp.statusText} ${url}`)
      }
      const buf = await resp.arrayBuffer()
      return new TextDecoder('iso-8859-1').decode(buf)
    }
    throw new Error(`rate-limited fetching ${url}`)
  }

  /**
   * POST an XHR-style form to tibia.com and return the JSON body.
   * Used for paginated auction sections (`handle_charactertrades.php`).
   */
  async postFormJson<T>(url: string, form: Record<string, string>, referer: string): Promise<T> {
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'en-US,en;q=0.9',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: referer,
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      await this.pace()
      this.lastRequest = performance.now()
      const init: TibiaFetchInit = {
        method: 'POST',
        headers,
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      }
      if (this.proxy) init.proxy = this.proxy
      const resp = await fetch(url, init)
      if (resp.status === 403 || resp.status === 429) {
        const sleepS = Math.min(300, 15 * 2 ** attempt)
        console.log(`[http] ${resp.status} on POST ${url}; backing off ${sleepS.toFixed(0)}s`)
        await sleep(sleepS * 1000)
        continue
      }
      if (!resp.ok) throw new Error(`[http] ${resp.status} ${resp.statusText} POST ${url}`)
      return (await resp.json()) as T
    }
    throw new Error(`rate-limited posting ${url}`)
  }
}
