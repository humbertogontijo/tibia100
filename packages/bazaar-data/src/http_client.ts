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

/**
 * tibia.com sits behind a Cloudflare per-IP rate limit (measured Dec 2026: roughly 20 requests
 * per 30 s, shared by page GETs and the outfit/mount POSTs; going over returns 429 for a while,
 * with no Retry-After). So one client = one evenly paced request stream:
 *
 * - requests are spaced `1 / rate` seconds apart (start of one to start of the next), so time
 *   spent parsing and writing overlaps the wait instead of adding to it;
 * - a 429 pauses everything for `cooldownS` and lowers the rate 15%; every 200 clean requests
 *   it creeps back up 2%, never above the configured ceiling (AIMD).
 */
export class TibiaHttp {
  /** Current requests/second (adapts between `minRate` and `maxRate`). */
  rate: number
  readonly maxRate: number
  readonly minRate = 0.2
  private nextSlot = 0
  private cleanStreak = 0
  private readonly proxy?: string
  private readonly timeoutMs: number
  private readonly cooldownS: number
  readonly counters = { requests: 0, rateLimited: 0 }

  constructor(options?: { rate?: number; timeoutS?: number; cooldownS?: number; proxy?: string }) {
    this.maxRate = options?.rate ?? 0.6
    this.rate = this.maxRate
    this.timeoutMs = (options?.timeoutS ?? 30) * 1000
    this.cooldownS = options?.cooldownS ?? 45
    this.proxy = resolveProxy(options?.proxy)
  }

  async close(): Promise<void> {
    /* stateless fetch */
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close()
  }

  private async pace(): Promise<void> {
    const now = performance.now()
    const wait = this.nextSlot - now
    this.nextSlot = Math.max(now, this.nextSlot) + 1000 / this.rate
    if (wait > 0) await sleep(wait)
    this.counters.requests += 1
  }

  private async onRateLimited(what: string): Promise<void> {
    this.counters.rateLimited += 1
    this.cleanStreak = 0
    this.rate = Math.max(this.minRate, this.rate * 0.85)
    console.log(`[http] 429 on ${what}; pausing ${this.cooldownS}s, rate → ${this.rate.toFixed(2)}/s`)
    await sleep(this.cooldownS * 1000)
    this.nextSlot = performance.now()
  }

  private onSuccess(): void {
    this.cleanStreak += 1
    if (this.cleanStreak >= 200 && this.rate < this.maxRate) {
      this.cleanStreak = 0
      this.rate = Math.min(this.maxRate, this.rate * 1.02)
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
      const init: TibiaFetchInit = {
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      }
      if (this.proxy) init.proxy = this.proxy

      let resp: Response
      try {
        resp = await fetch(url, init)
      } catch (exc) {
        if (attempt >= 2) throw exc
        console.log(`[http] network error on ${url}: ${exc}; retrying`)
        await sleep(5000 * (attempt + 1))
        continue
      }
      if (resp.status === 403 || resp.status === 429) {
        await resp.arrayBuffer()
        await this.onRateLimited(url)
        continue
      }
      if (!resp.ok) {
        throw new Error(`[http] ${resp.status} ${resp.statusText} ${url}`)
      }
      const buf = await resp.arrayBuffer()
      this.onSuccess()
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
      const init: TibiaFetchInit = {
        method: 'POST',
        headers,
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      }
      if (this.proxy) init.proxy = this.proxy
      const resp = await fetch(url, init)
      if (resp.status === 403 || resp.status === 429) {
        await resp.arrayBuffer()
        await this.onRateLimited(`POST ${url}`)
        continue
      }
      if (!resp.ok) throw new Error(`[http] ${resp.status} ${resp.statusText} POST ${url}`)
      const body = (await resp.json()) as T
      this.onSuccess()
      return body
    }
    throw new Error(`rate-limited posting ${url}`)
  }
}
