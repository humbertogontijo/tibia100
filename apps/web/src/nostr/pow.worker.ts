/** Mines a NIP-13 nonce off the main thread (`client.ts` `withPow`). */
import { minePow } from 'nostr-tools/nip13'
import type { UnsignedEvent } from 'nostr-tools/pure'

self.onmessage = (m: MessageEvent<{ event: UnsignedEvent; difficulty: number }>) => {
  self.postMessage(minePow(m.data.event, m.data.difficulty))
}
