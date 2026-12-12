import type { Lang } from '../site/i18n'

/**
 * What a stored translation is found by. It names no slide, deployment or page
 * number: pages with the same sentences share a translation.
 */
export type PageKey = Readonly<{
  pageHash: string
  sourceLang: Lang
  targetLang: Lang
  version: string
}>

/** Only Japanese and English are translated, so the source is the other one. */
export function sourceLangFor(target: Lang): Lang {
  return target === 'en' ? 'ja' : 'en'
}

/** SHA-256 of the UTF-8 of `JSON.stringify(sentences)`, as 64 lowercase hex characters. */
export async function pageHashOf(
  sentences: readonly string[],
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(sentences)),
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export async function pageKeyOf(
  input: Readonly<{
    sentences: readonly string[]
    target: Lang
    version: string
  }>,
): Promise<PageKey> {
  return {
    pageHash: await pageHashOf(input.sentences),
    sourceLang: sourceLangFor(input.target),
    targetLang: input.target,
    version: input.version,
  }
}
