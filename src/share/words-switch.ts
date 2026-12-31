import type { Lang } from '../site/i18n'

/** What the way back to the words of the slides is called, on every page (F50-AC277). */
export const WORDS_SWITCH: Readonly<Record<Lang, string>> = {
  ja: '自動翻訳',
  en: 'Automatic translation',
}

/**
 * Whatever is in the language of the reader on a page of another: titles, names, covers
 * that came with the page, and those that were laid over others. While any of it is
 * seen, there is a way back to the page's own words (F50-AC302, F50-AC312).
 */
export const IN_READERS_LANGUAGE = `:is(
  [data-title-translated],
  [data-own-words],
  img[data-cover]:is([src*='/ja/'], [src*='/en/']):not([src^='http']),
  img[data-cover] + img:not([data-preview-image])
)`

/** The rule that hides the switch while nothing is there to be turned back. */
export const noWaySeen = (seen: string) =>
  `body:not(:has(main ${IN_READERS_LANGUAGE}${seen})) .words-switch:not([data-was-pressed])`
