import type { TranslationChoice } from './translation-choice'
import type { NoticeState } from './viewer-translation-notice'

/** The switch of the translation in the row of pages: its place alone, or on or off. */
export type TranslationMark = 'absent' | 'place' | 'on' | 'off'

/**
 * What is there next. Nothing in the row moves for as long as the page is open: a place
 * that was taken is kept, also when no translation comes, and a switch that was there
 * stays on pages that have nothing to translate. Who wants the lists under the slides in
 * their own words gets no switch for slides that have never been translated.
 */
export function nextTranslationMark(
  mark: TranslationMark,
  {
    choice,
    notice,
    waiting,
  }: { choice: TranslationChoice; notice: NoticeState; waiting: boolean },
): TranslationMark {
  if (choice.kind === 'original') return mark === 'absent' ? 'absent' : 'off'
  if (notice === 'shown' || mark === 'on' || mark === 'off') return 'on'
  if (notice === 'reserved' || waiting || mark === 'place') return 'place'
  return 'absent'
}
