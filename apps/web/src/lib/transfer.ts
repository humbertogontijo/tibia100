/**
 * Moving a character in and out of Tibia100, in three forms:
 *
 * - `link`: our share link (`lib/share.ts`), the character deflated into the URL fragment.
 * - `file`: our character file (`data/characterFile.ts`): Tibia Draptor's layout with game ids and
 *   everything we track.
 * - `draptor`: Tibia Draptor's character file, with its ids, to import there.
 *
 * `readTransfer` recognises any of them (and a Char Bazaar auction link) from pasted text or a
 * file's contents; `saveTransfer` adds what it read to the list.
 */
import type { Catalog } from '../data/catalog'
import {
  characterFileName,
  fromCharacterFile,
  isCharacterFile,
  mergeFileData,
  nameFromCharacterFileName,
  toCharacterFile,
  type CharacterFile,
  type FileRead,
} from '../data/characterFile'
import {
  fileToCharacter,
  getCharacters,
  newCharacter,
  saveCharacter,
  withAchievementUnlocks,
  type Character,
} from '../data/characters'
import { findOnTibia, normalizeName } from '../data/lookup'
import { parseShared, saveShared, shareLink } from './share'

export type TransferFormat = 'link' | 'file' | 'draptor'

export const TRANSFER_FORMATS: TransferFormat[] = ['link', 'file', 'draptor']

/** The two file formats: ours (`file`, the default) and Tibia Draptor's. */
export type FileFormat = Exclude<TransferFormat, 'link'>

/** The character in the given form: the text to copy, and the file name for the file forms. */
export function exportAs(c: Character, format: TransferFormat, catalog: Catalog | null): { text: string; fileName?: string } {
  if (format === 'link') return { text: shareLink(c) }
  const file = toCharacterFile(c, catalog, format === 'draptor' ? 'draptor' : 'game')
  return { text: JSON.stringify(file, null, 1), fileName: characterFileName(c.name) }
}

export type TransferRead =
  | { kind: 'auction'; auctionId: number }
  | { kind: 'link'; character: Character }
  /** One of our character files: the whole character, its own id and details. */
  | { kind: 'file'; character: Character }
  /**
   * A Tibia Draptor file. `name` is null when neither the file nor its file name says (the caller
   * asks for it). `read` is what it holds; `saveTransfer` merges it into the character of that name.
   */
  | { kind: 'draptor'; name: string | null; read: FileRead; file: CharacterFile }
  /** Our file or Draptor's, but the catalog isn't loaded yet to place Draptor's ids. */
  | { kind: 'needsCatalog' }
  /** Read `as` our file, but it is a Tibia Draptor file (it has no game ids or no name). */
  | { kind: 'wrongFormat'; detected: FileFormat }

/** The auction id in a shared Char Bazaar link (`…/snapshot/auction#<id>`). */
function auctionInLink(text: string): number | null {
  const m = /\/snapshot\/auction#(\d+)$/.exec(text.trim())
  const id = m ? Number(m[1]) : NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Read a character from pasted text or a file's contents: a share link (or its code), a Char Bazaar
 * auction link, our character file or Tibia Draptor's. `fileName` helps name a Draptor file
 * (Draptor puts the name only there). Null when it's none of these.
 *
 * `as` says how to read a character file; without it the file says. As `draptor`, any character
 * file (ours too) is merged into the character of its name, only adding. As `file`, it must be one
 * of ours, restored whole; a Draptor file reads as `wrongFormat`.
 */
export function readTransfer(
  text: string,
  catalog: Catalog | null,
  fileName?: string,
  as?: FileFormat,
): TransferRead | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return null
    }
    if (!isCharacterFile(parsed)) return null
    const ours = parsed.ids === 'game' && typeof parsed.name === 'string' && parsed.name.trim() !== ''
    if (ours && as !== 'draptor') return { kind: 'file', character: fileToCharacter(parsed, catalog) }
    if (as === 'file') return { kind: 'wrongFormat', detected: 'draptor' }
    if (!catalog) return { kind: 'needsCatalog' }
    const name =
      (typeof parsed.name === 'string' && parsed.name.trim()) || (fileName ? nameFromCharacterFileName(fileName) : null)
    return { kind: 'draptor', name, read: fromCharacterFile(parsed, catalog), file: parsed }
  }
  const auctionId = auctionInLink(trimmed)
  if (auctionId) return { kind: 'auction', auctionId }
  const character = parseShared(trimmed)
  return character ? { kind: 'link', character } : null
}

/** The saved character `read` would update, if any. */
export function existingFor(read: TransferRead, name?: string): Character | undefined {
  const all = getCharacters()
  if (read.kind === 'link') {
    const key = normalizeName(read.character.name)
    return all.find((c) => c.source.kind === 'shared' && normalizeName(c.name) === key)
  }
  if (read.kind === 'file') return all.find((c) => c.id === read.character.id)
  if (read.kind === 'draptor') {
    const key = normalizeName(name ?? read.name ?? '')
    return key ? all.find((c) => c.source.kind !== 'shared' && normalizeName(c.name) === key) : undefined
  }
  return undefined
}

/**
 * Save what was read:
 * - a share link: a read-only shared copy, replacing an earlier copy of the same character;
 * - our file: the character as it was, replacing the one with the same id;
 * - a Draptor file: merged into your character of that name (only adds), or a new character whose
 *   world, vocation and level come from tibia.com when it answers.
 */
export async function saveTransfer(
  read: Extract<TransferRead, { kind: 'link' | 'file' | 'draptor' }>,
  catalog: Catalog | null,
  name?: string,
): Promise<{ character: Character; updated: boolean }> {
  if (read.kind === 'link') return saveShared(read.character)
  const existing = existingFor(read, name)
  if (read.kind === 'file') return { character: saveCharacter(read.character), updated: existing != null }
  const charName = (name ?? read.name ?? '').trim()
  if (!charName) throw new Error('A Draptor file needs a character name')
  let base = existing
  if (!base) {
    const live = await findOnTibia(charName).catch(() => null)
    base = newCharacter({
      name: live?.name ?? charName,
      ...(live ? { world: live.world, vocation: live.vocation, level: live.level || null, sex: live.sex } : {}),
    })
  }
  let merged = mergeFileData(base, read.read.data)
  if (catalog) merged = withAchievementUnlocks(catalog, merged).next
  return { character: saveCharacter(merged), updated: existing != null }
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
