import type { Lang } from '../site/i18n'

export const hasKanaOrKanji = (text: string) =>
  /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text)

/**
 * Whether a picture of slides may be in another language than the reader's. Slides with
 * Japanese in their title are taken to have it on their cover, so a reader of it needs no
 * other: to find that out of the cover itself takes the service a browser and some
 * seconds. A title without says nothing, as many a talk in Japanese has one (F50-AC240).
 */
export const mayDiffer = (title: string, language: Lang) =>
  language !== 'ja' || !hasKanaOrKanji(title)

/**
 * Whether asking for a translation can end in one. A page already in the
 * reader's language, or in a script of neither Japanese nor English, is not
 * worth the call. The model still decides the language of a page that passes.
 */
export function worthAsking(
  sentences: readonly string[],
  target: Lang,
): boolean {
  const text = sentences.join('')
  if (target === 'en') return hasKanaOrKanji(text)
  if (hasKanaOrKanji(text)) return false

  const hasLatin = /\p{Script=Latin}/u.test(text)
  // Letters of the common script (µ, ℓ, ー) belong to no one language, so they do not count.
  const hasNonLatinLetter =
    /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u.test(
      text,
    )
  return hasLatin && !hasNonLatinLetter
}
