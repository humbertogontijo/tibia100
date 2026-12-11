# Observer proxy

Tibia Observer (`observer.tibia.com`) accepts no calls from websites: it sends no CORS headers, so a
browser refuses to hand its answers to a page. Tibia100 sends its Observer calls here instead, and
this Worker forwards them. That is all it does.

## What it can and can't do

- **It sees the session token.** Each call carries the player's Observer bearer token, and the
  proxy passes it on to Observer. There is no way around that for a proxy.
- **It has nowhere to keep it.** [`wrangler.jsonc`](wrangler.jsonc) binds no KV, D1, R2, Durable
  Object or queue. Its only binding is a rate limiter that counts requests per IP for a minute.
- **It keeps no logs.** `observability` and `logpush` are off, and the code has no `console` call.
- **It forwards only what the site uses.** Known Observer endpoints
  ([`packages/tibia-observer/src/endpoints.ts`](../../packages/tibia-observer/src/endpoints.ts)),
  for the site's origin only; everything else is refused before anything is sent.

The whole Worker is [`src/index.ts`](src/index.ts) and [`src/proxy.ts`](src/proxy.ts).

## Checking what is running

The proxy is deployed only by the public workflow
[`.github/workflows/workers.yml`](../../.github/workflows/workers.yml), which passes the commit it
built. `GET /version` answers with that commit and the workflow run:

```
curl https://proxy.tibia100.workers.dev/version
```

The site shows both where you link your account. This is evidence, not proof: Cloudflare offers no
way for an outsider to check which code a Worker runs, and whoever owns the account could deploy
something else by hand (it would then name no commit). If that isn't enough, run your own.

## Run your own

You need a free Cloudflare account and [Bun](https://bun.sh).

```
git clone https://github.com/humbertogontijo/tibia100
cd tibia100
bun install
cd apps/proxy
bunx wrangler login
bunx wrangler deploy
```

Wrangler prints your proxy's address (`https://proxy.<your-subdomain>.workers.dev`). On Tibia100,
open Account → Tibia Observer → "Use your own proxy instead" and enter it. From then on your Observer
calls go through your Worker and never through Tibia100's.

If you use Tibia100 from another address than `https://humbertogontijo.github.io`, add that origin
to `ALLOWED_ORIGINS` in `wrangler.jsonc` before deploying.
