import { describe, expect, test } from 'bun:test'
import {
  BrowserTransferError,
  decryptEnvelopeWithKey,
  encodePublicKey,
  encryptPayloadForKey,
  generateBrowserKeyPair,
  type BrowserTransferPayload,
} from './browserTransfer'

describe('browserTransfer (per-browser keypair pairing)', () => {
  const sample: BrowserTransferPayload = {
    version: 1,
    exportedAt: '2026-12-09T20:00:00.000Z',
    characters: [{ app: 'Tibia100', ids: 'game', name: 'Bubble', world: 'Antica' }],
    observer: {
      session: {
        bearerToken: 'secret-observer-token-123',
        linkedAt: '2026-12-01T10:00:00.000Z',
        refreshedAt: '2026-12-09T10:00:00.000Z',
        expired: false,
      },
      advanced: true,
    },
  }

  test('encrypts for target browser public key and decrypts with its private key', async () => {
    const browserB = await generateBrowserKeyPair()
    const keyB = await encodePublicKey(browserB.publicKey)
    expect(keyB.startsWith('T100-KEY-')).toBe(true)

    const envelope = await encryptPayloadForKey(sample, keyB)
    const serialized = JSON.stringify(envelope)
    // Plaintext secret must not appear in the ciphertext envelope.
    expect(serialized).not.toContain('secret-observer-token-123')
    expect(serialized).not.toContain('Bubble')

    const decrypted = await decryptEnvelopeWithKey(serialized, browserB.privateKey)
    expect(decrypted).toEqual(sample)
  })

  test('fails with wrongBrowser when decrypted by a different browser keypair', async () => {
    const browserB = await generateBrowserKeyPair()
    const browserC = await generateBrowserKeyPair()
    const keyB = await encodePublicKey(browserB.publicKey)

    const envelope = await encryptPayloadForKey(sample, keyB)
    await expect(decryptEnvelopeWithKey(JSON.stringify(envelope), browserC.privateKey)).rejects.toMatchObject({
      code: 'wrongBrowser',
    })
  })

  test('rejects invalid pairing keys', async () => {
    await expect(encryptPayloadForKey(sample, 'not-a-key')).rejects.toBeInstanceOf(BrowserTransferError)
    await expect(encryptPayloadForKey(sample, 'T100-KEY-abc')).rejects.toMatchObject({ code: 'invalidKey' })
  })

  test('rejects non-transfer JSON files', async () => {
    const browserB = await generateBrowserKeyPair()
    await expect(decryptEnvelopeWithKey('{"app":"Tibia100","version":3}', browserB.privateKey)).rejects.toMatchObject({
      code: 'invalidFile',
    })
  })
})
