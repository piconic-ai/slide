import { sha256, sha256Hex } from '../translations/sha256'
import type { StoredTranslation } from '../translations/store'

/**
 * Translations that go with the page of some slides: of the page that is opened and of
 * those after it. The service cannot tell which words a reader will see, as the slides
 * tell them in the browser, nor whether the words that a browser sent it are of these
 * slides. So what stands here can be opened only with the very words that it
 * translates (F50-AC288): neither what an author has taken away nor what somebody made
 * up can be read in the page by anyone who does not have it already.
 */
export type KeptPages = Readonly<Record<string, string>>

/**
 * Three pages of slides say a tenth of this. Anybody may send words to be kept as
 * theirs, and can make the page no heavier than this. What does not fit is asked for
 * as before.
 */
const MAX_CHARS = 32 * 1024
const BLOCK = 32
const NAME_CHARS = 32

/** Names a page without telling the hash of its words, which opens it. */
const nameOf = (hash: string) => sha256Hex(`name:${hash}`).slice(0, NAME_CHARS)

/** Turns bytes into others by the hash of the words, and back. */
function turn(bytes: Uint8Array, hash: string): Uint8Array {
  const turned = bytes.slice()
  for (let start = 0; start < bytes.length; start += BLOCK) {
    const mask = sha256(`${hash}:${start / BLOCK}`)
    for (const [i, byte] of mask.entries())
      if (start + i < turned.length) turned[start + i]! ^= byte
  }
  return turned
}

const isBlank = (text: string) => text.trim() === ''

/** By the hash of the words of each page. One with a blank text counts as none, as an answer would. */
export function keptPagesOf(
  kept: ReadonlyMap<string, StoredTranslation>,
): KeptPages {
  const pages: Record<string, string> = {}
  let chars = '{}'.length
  for (const [hash, answer] of kept) {
    const texts = answer.kind === 'translated' ? answer.texts : null
    if (texts?.some(isBlank)) continue
    const bytes = new TextEncoder().encode(JSON.stringify(texts))
    // As base64, with its name. What will not go along is not worked on either.
    const length =
      Math.ceil(bytes.length / 3) * 4 + NAME_CHARS + '"":"",'.length
    if (chars + length > MAX_CHARS) continue
    chars += length
    pages[nameOf(hash)] = btoa(
      Array.from(turn(bytes, hash), (b) => String.fromCharCode(b)).join(''),
    )
  }
  return pages
}

/** Whether these pages hold a translation of any of these words. */
export const areAmong = (
  pages: KeptPages,
  hashes: readonly string[],
  kept: ReadonlyMap<string, StoredTranslation>,
) =>
  hashes.some(
    (hash) =>
      kept.get(hash)?.kind === 'translated' &&
      Object.hasOwn(pages, nameOf(hash)),
  )

/** What an older service or anybody else left there may be anything. */
export function parseKeptPages(text: string | null | undefined): KeptPages {
  try {
    const value: unknown = JSON.parse(text ?? '')
    if (value === null || typeof value !== 'object') return {}
    return Object.fromEntries(
      Object.entries(value).filter(([, locked]) => typeof locked === 'string'),
    )
  } catch {
    return {}
  }
}

/**
 * The translation of the words with this hash: null where there is none to make, and
 * undefined where none came with the page.
 */
export function openKept(
  pages: KeptPages,
  hash: string,
): readonly string[] | null | undefined {
  const locked = pages[nameOf(hash)]
  if (locked === undefined) return undefined
  try {
    const bytes = Uint8Array.from(atob(locked), (char) => char.charCodeAt(0))
    const texts: unknown = JSON.parse(
      new TextDecoder().decode(turn(bytes, hash)),
    )
    if (texts === null) return null
    return Array.isArray(texts) && texts.every((t) => typeof t === 'string')
      ? texts
      : undefined
  } catch {
    return undefined
  }
}
