import {
  choiceAllowsTranslation,
  type TranslationChoice,
} from './translation-choice'

export type NoticeText =
  | 'title'
  | 'description'
  | 'article'
  | 'article-frame'
  | 'article-page'
export type NoticeState = 'hidden' | 'reserved' | 'shown'

export function frameNotice(states: readonly NoticeState[]): NoticeState {
  if (states.includes('shown')) return 'shown'
  return states.includes('reserved') ? 'reserved' : 'hidden'
}

export function viewerTranslationNotice(
  choice: TranslationChoice,
  frame: NoticeState,
  textShown: boolean,
  pending: ReadonlySet<NoticeText>,
): NoticeState {
  if (!choiceAllowsTranslation(choice)) return 'hidden'
  if (frame === 'shown' || textShown) return 'shown'
  return frame === 'reserved' || pending.size > 0 ? 'reserved' : 'hidden'
}
