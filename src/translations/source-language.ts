import type { Lang } from '../site/i18n'

export const hasKanaOrKanji = (text: string) =>
  /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text)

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
