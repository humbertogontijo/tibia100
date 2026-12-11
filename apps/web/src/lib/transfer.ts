/**
 * Moving a character in and out of Tibia100, in two forms:
 *
 * - `link`: our share link (`share/link.ts`): the character as one event (`share/kinds/character.ts`)
 *   in the URL fragment. Unsigned, so it is made without the Nostr bundle.
 * - `file`: our character file (`data/characterFile.ts`): everything we track, with the game's ids.
 *
 * `readTransfer` recognises either (and a Char Bazaar auction link) from pasted text or a file's
 * contents; `saveTransfer` adds what it read to the list.
 */
import type { Catalog } from '../data/catalog'
import { characterFileName, isCharacterFile, toCharacterFile } from '../data/characterFile'
import { fileToCharacter, getCharacters, saveCharacter, type Character } from '../data/characters'
import { normalizeName } from '../data/lookup'
import { characterCodec } from '../share/kinds/character'
import { decodeBundle, fragmentOf, linkFor } from '../share/link'
import { saveShared } from './share'

export type TransferFormat = 'link' | 'file'

/** The character in the given form: the text to copy, and the file name for the file form. */
export function exportAs(c: Character, format: TransferFormat, catalog: Catalog | null): { text: string; fileName?: string } {
  if (format === 'link') return { text: linkFor([characterCodec.toEvent(c, Date.now())]) }
  const file = toCharacterFile(c, catalog)
  return { text: JSON.stringify(file, null, 1), fileName: characterFileName(c.name) }
}

type TransferRead =
  | { kind: 'auction'; auctionId: number }
  | { kind: 'link'; character: Character }
  /** One of our character files: the whole character, its own id and details. */
  | { kind: 'file'; character: Character }

/** The auction id in a shared Char Bazaar link (`…/snapshot/auction#<id>`). */
function auctionInLink(text: string): number | null {
  const m = /\/snapshot\/auction#(\d+)$/.exec(text.trim())
  const id = m ? Number(m[1]) : NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Read a character from pasted text or a file's contents: a share link (or its code), a Char Bazaar
 * auction link, or one of our character files (`ids: 'game'`, with a name). Null when it's none of
 * these.
 */
export function readTransfer(text: string, catalog: Catalog | null): TransferRead | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return null
    }
    if (!isCharacterFile(parsed) || parsed.ids !== 'game') return null
    if (typeof parsed.name !== 'string' || parsed.name.trim() === '') return null
    return { kind: 'file', character: fileToCharacter(parsed, catalog) }
  }
  const auctionId = auctionInLink(trimmed)
  if (auctionId) return { kind: 'auction', auctionId }
  const events = decodeBundle(fragmentOf(trimmed))
  const event = events?.find((e) => e.kind === characterCodec.kind)
  const character = event ? characterCodec.fromEvent(event, Date.now()) : null
  return character ? { kind: 'link', character } : null
}

/** The saved character `read` would update, if any. */
export function existingFor(read: TransferRead): Character | undefined {
  const all = getCharacters()
  if (read.kind === 'link') {
    const key = normalizeName(read.character.name)
    return all.find((c) => c.source.kind === 'shared' && normalizeName(c.name) === key)
  }
  if (read.kind === 'file') return all.find((c) => c.id === read.character.id)
  return undefined
}

/**
 * Save what was read:
 * - a share link: a read-only shared copy, replacing an earlier copy of the same character;
 * - our file: the character as it was, replacing the one with the same id.
 */
export async function saveTransfer(read: Extract<TransferRead, { kind: 'link' | 'file' }>): Promise<{ character: Character; updated: boolean }> {
  if (read.kind === 'link') return saveShared(read.character)
  const existed = existingFor(read) != null
  return { character: saveCharacter(read.character), updated: existed }
}

/**
 * Hand a file to the viewer: the system share sheet when the browser can share files (phones),
 * else a download.
 */
export async function shareOrSaveFile(text: string, fileName: string): Promise<'shared' | 'saved'> {
  const file = new File([text], fileName, { type: 'application/json' })
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'shared'
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
  return 'saved'
}
