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

/** What is read out beside the switch: that one waits, or that there is a translation. */
export type TranslationWords = 'none' | 'waiting' | 'translated'

/**
 * What is read out next. It is said once that there is a translation, and not on every
 * page again; after a wait only where one came.
 */
export function nextTranslationWords(
  words: TranslationWords,
  {
    mark,
    notice,
    waiting,
  }: { mark: TranslationMark; notice: NoticeState; waiting: boolean },
): TranslationWords {
  if (waiting) return 'waiting'
  if (mark !== 'on') return 'none'
  return notice === 'shown' || words === 'translated' ? 'translated' : 'none'
}
