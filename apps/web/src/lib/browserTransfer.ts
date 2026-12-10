/**
 * The account export: everything that is the visitor's on Tibia100 (saved characters, Tibia
 * Observer and every account setting, `data/accountSettings.ts`), moved to another browser with
 * end-to-end encryption through per-browser keypair pairing. (One character on its own moves as a
 * character file or share link instead, `lib/transfer.ts`.)
 *
 * Each browser generates a non-extractable ECDH P-256 keypair stored in IndexedDB.
 * - Receiving browser shares its public pairing key (`T100-KEY-...`).
 * - Sending browser encrypts the payload to that public key (ephemeral ECDH + HKDF-SHA256 + AES-256-GCM).
 * - Only the receiving browser's private key can decrypt the resulting file.
 */
import type { Catalog } from '../data/catalog'
import { toCharacterFile } from '../data/characterFile'
import { exportSettings, importSettings, type AccountSettings } from '../data/accountSettings'
import { getCharacters, mergeCharacterFiles } from '../data/characters'
import { exportObserverData, importObserverData, type ObserverExportData } from '../observer/engine'

const KEY_PREFIX = 'T100-KEY-'
const INFO = new TextEncoder().encode('tibia100-browser-transfer-v1')
const DB_NAME = 'tibia100:browser-keys'
const STORE_NAME = 'keys'
const KEY_ID = 'pairing'

export type BrowserTransferEnvelope = {
  app: 'Tibia100'
  kind: 'browser-transfer'
  version: 1
  epk: string
  salt: string
  iv: string
  ct: string
}

export type BrowserTransferPayload = {
  /** 1: characters and Observer only; 2 adds the account settings. */
  version: 1 | 2
  exportedAt: string
  characters: unknown[]
  observer: ObserverExportData | null
  settings?: AccountSettings
}

export type BrowserTransferErrorCode = 'invalidKey' | 'invalidFile' | 'wrongBrowser' | 'unsupported'

export class BrowserTransferError extends Error {
  constructor(
    public readonly code: BrowserTransferErrorCode,
    message: string,
  ) {
    super(message)
  }
}

// ---- base64url helpers ----------------------------------------------------------------------

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const clean = str.trim().replace(/-/g, '+').replace(/_/g, '/')
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4))
  const bin = atob(clean + pad)
  const buf = new ArrayBuffer(bin.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// ---- IndexedDB key storage ------------------------------------------------------------------

let memoryPair: CryptoKeyPair | null = null

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function loadStoredKeyPair(): Promise<CryptoKeyPair | null> {
  if (typeof indexedDB === 'undefined') return memoryPair
  const db = await openKeyDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(KEY_ID)
    req.onsuccess = () => resolve((req.result as CryptoKeyPair | undefined) ?? null)
    req.onerror = () => reject(req.error)
    tx.oncomplete = () => db.close()
  })
}

async function saveStoredKeyPair(pair: CryptoKeyPair): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    memoryPair = pair
    return
  }
  const db = await openKeyDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(pair, KEY_ID)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

function subtle(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new BrowserTransferError('unsupported', 'Web Crypto API is not available in this browser')
  }
  return crypto.subtle
}

/** Generate a fresh non-extractable ECDH P-256 keypair. */
export async function generateBrowserKeyPair(): Promise<CryptoKeyPair> {
  return subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
}

/** Return this browser's persistent pairing keypair, creating it on first use. */
export async function getOrCreateBrowserKeyPair(): Promise<CryptoKeyPair> {
  const existing = await loadStoredKeyPair()
  if (existing?.privateKey && existing?.publicKey) return existing
  const pair = await generateBrowserKeyPair()
  await saveStoredKeyPair(pair)
  return pair
}

/** Encode a P-256 public key as a copyable `T100-KEY-...` string. */
export async function encodePublicKey(publicKey: CryptoKey): Promise<string> {
  const raw = await subtle().exportKey('raw', publicKey)
  return KEY_PREFIX + toBase64Url(new Uint8Array(raw))
}

/** Get this browser's copyable pairing key (`T100-KEY-...`). */
export async function getBrowserPairingKey(): Promise<string> {
  const pair = await getOrCreateBrowserKeyPair()
  return encodePublicKey(pair.publicKey)
}

/** Decode and validate a `T100-KEY-...` string into an ECDH P-256 public key. */
export async function decodePublicKey(keyText: string): Promise<CryptoKey> {
  const trimmed = keyText.trim()
  if (!trimmed.startsWith(KEY_PREFIX)) {
    throw new BrowserTransferError('invalidKey', 'Pairing key must start with T100-KEY-')
  }
  try {
    const raw = fromBase64Url(trimmed.slice(KEY_PREFIX.length))
    if (raw.length !== 65 || raw[0] !== 0x04) {
      throw new BrowserTransferError('invalidKey', 'Invalid pairing key length')
    }
    return await subtle().importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  } catch (err) {
    if (err instanceof BrowserTransferError) throw err
    throw new BrowserTransferError('invalidKey', 'Invalid pairing key')
  }
}

async function deriveAesKey(sharedBits: ArrayBuffer, salt: Uint8Array<ArrayBuffer>, usages: KeyUsage[]): Promise<CryptoKey> {
  const hkdfKey = await subtle().importKey('raw', sharedBits, 'HKDF', false, ['deriveKey'])
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: INFO },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  )
}

/** Encrypt a payload so only the browser holding the private key for `targetKeyText` can decrypt it. */
export async function encryptPayloadForKey(
  payload: BrowserTransferPayload,
  targetKeyText: string,
): Promise<BrowserTransferEnvelope> {
  const targetPublicKey = await decodePublicKey(targetKeyText)
  const ephemeral = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  const sharedBits = await subtle().deriveBits({ name: 'ECDH', public: targetPublicKey }, ephemeral.privateKey, 256)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const aesKey = await deriveAesKey(sharedBits, salt, ['encrypt'])
  const plaintext = new TextEncoder().encode(JSON.stringify(payload))
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: INFO }, aesKey, plaintext)
  const epkRaw = await subtle().exportKey('raw', ephemeral.publicKey)

  return {
    app: 'Tibia100',
    kind: 'browser-transfer',
    version: 1,
    epk: toBase64Url(new Uint8Array(epkRaw)),
    salt: toBase64Url(salt),
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(ct)),
  }
}

export function isBrowserTransferEnvelope(v: unknown): v is BrowserTransferEnvelope {
  const o = v as Partial<BrowserTransferEnvelope> | null
  return (
    !!o &&
    o.app === 'Tibia100' &&
    o.kind === 'browser-transfer' &&
    o.version === 1 &&
    typeof o.epk === 'string' &&
    typeof o.salt === 'string' &&
    typeof o.iv === 'string' &&
    typeof o.ct === 'string'
  )
}

/** Decrypt an envelope using the given private key. */
export async function decryptEnvelopeWithKey(
  text: string,
  privateKey: CryptoKey,
): Promise<BrowserTransferPayload> {
  let parsed: unknown
  try {
    parsed = JSON.parse(text.trim())
  } catch {
    throw new BrowserTransferError('invalidFile', 'Not a valid Tibia100 encrypted browser transfer file')
  }
  if (!isBrowserTransferEnvelope(parsed)) {
    throw new BrowserTransferError('invalidFile', 'Not a valid Tibia100 encrypted browser transfer file')
  }
  try {
    const epkRaw = fromBase64Url(parsed.epk)
    const epk = await subtle().importKey('raw', epkRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
    const sharedBits = await subtle().deriveBits({ name: 'ECDH', public: epk }, privateKey, 256)
    const salt = fromBase64Url(parsed.salt)
    const iv = fromBase64Url(parsed.iv)
    const ct = fromBase64Url(parsed.ct)
    const aesKey = await deriveAesKey(sharedBits, salt, ['decrypt'])
    const plaintext = await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: INFO }, aesKey, ct)
    const payload = JSON.parse(new TextDecoder().decode(plaintext)) as BrowserTransferPayload
    if (!payload || (payload.version !== 1 && payload.version !== 2) || !Array.isArray(payload.characters)) {
      throw new BrowserTransferError('invalidFile', 'Corrupted transfer payload')
    }
    return payload
  } catch (err) {
    if (err instanceof BrowserTransferError) throw err
    throw new BrowserTransferError('wrongBrowser', 'This file was encrypted for a different browser')
  }
}

/** Export this browser's account (characters, Observer, settings), encrypted for `targetKeyText`. */
export async function exportBrowserTransfer(
  targetKeyText: string,
  catalog: Catalog | null,
): Promise<{ text: string; fileName: string; characterCount: number; hasObserver: boolean }> {
  const characters = getCharacters().map((c) => toCharacterFile(c, catalog))
  const observer = exportObserverData()
  const payload: BrowserTransferPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    characters,
    observer,
    settings: exportSettings(),
  }
  const envelope = await encryptPayloadForKey(payload, targetKeyText)
  return {
    text: JSON.stringify(envelope, null, 1),
    fileName: `Tibia100-account-${new Date().toISOString().slice(0, 10)}.json`,
    characterCount: characters.length,
    hasObserver: observer !== null,
  }
}

/**
 * Decrypt and restore an account export made for this browser. Settings are written as stored, so
 * the page has to reload for them to apply (`settingCount` > 0).
 */
export async function importBrowserTransfer(
  text: string,
  catalog: Catalog | null,
): Promise<{ characterCount: number; hasObserver: boolean; settingCount: number }> {
  const pair = await getOrCreateBrowserKeyPair()
  const payload = await decryptEnvelopeWithKey(text, pair.privateKey)
  const characterCount = payload.characters.length > 0 ? mergeCharacterFiles(payload.characters, catalog) : 0
  const settingCount = importSettings(payload.settings)
  let hasObserver = false
  if (payload.observer?.session?.bearerToken) {
    importObserverData(payload.observer)
    hasObserver = true
  }
  return { characterCount, hasObserver, settingCount }
}
