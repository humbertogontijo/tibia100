/** Test preload (bunfig.toml): Bun has no `cloudflare:workers`, and the Durable Object base class is all the Worker takes from it. */
import { mock } from 'bun:test'

mock.module('cloudflare:workers', () => ({ DurableObject: class {} }))
