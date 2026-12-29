import type { TranslationChoice } from './translation-choice'
import type { NoticeState } from './viewer-translation-notice'

/** The switch of the translation in the row of pages: its place alone, or on or off. */
export type TranslationMark = 'absent' | 'place' | 'on' | 'off'

/**
 * What is there next. Nothing in the row moves for as long as the page is open: a place
 * that was taken is kept, also when no translation comes, and a switch that was there
 * stays on pages that have nothing to translate. Who wants the lists under the slides in
 * their own words gets no switch for slides that have not been seen translated.
 */
export function nextTranslationMark(
  mark: TranslationMark,
  {
    choice,
    notice,
    waiting,
  }: { choice: TranslationChoice; notice: NoticeState; waiting: boolean },
): TranslationMark {
  const wasThere = mark === 'on' || mark === 'off'
  if (choice.kind === 'original') return wasThere ? 'off' : mark
  if (notice === 'shown' || wasThere) return 'on'
  if (notice === 'reserved' || waiting || mark === 'place') return 'place'
  return 'absent'
}

/** What is read out beside the switch. A wait that brought nothing ends without a word. */
export type TranslationWords = 'none' | 'waiting' | 'in-vain' | 'translated'

/**
 * What is read out next. That there is a translation is said once, and not on every page
 * again; after a wait only where it was for the page that one waited for.
 */
export function nextTranslationWords(
  words: TranslationWords,
  {
    mark,
    notice,
    isPageShown,
    waiting,
  }: {
    mark: TranslationMark
    /** Of the page and the words around it. */
    notice: NoticeState
    /** Whether the page itself is seen translated. */
    isPageShown: boolean
    waiting: boolean
  },
): TranslationWords {
  if (waiting) return 'waiting'
  if (mark !== 'on') return 'none'
  if (isPageShown) return 'translated'
  if (words === 'waiting' || words === 'in-vain') return 'in-vain'
  return notice === 'shown' || words === 'translated' ? 'translated' : 'none'
}
