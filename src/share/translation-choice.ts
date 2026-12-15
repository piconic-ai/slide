export type TranslationChoice =
  | { kind: 'auto-unseen' }
  | { kind: 'auto-seen' }
  | { kind: 'original' }

export const INITIAL_TRANSLATION_CHOICE: TranslationChoice = {
  kind: 'auto-unseen',
}

export type TranslationChoiceEvent =
  | { kind: 'shown' }
  | { kind: 'original' }
  | { kind: 'auto' }

export function nextTranslationChoice(
  choice: TranslationChoice,
  event: TranslationChoiceEvent,
): TranslationChoice {
  switch (event.kind) {
    case 'shown':
      return choice.kind === 'auto-unseen' ? { kind: 'auto-seen' } : choice
    case 'original':
      return choice.kind === 'original' ? choice : { kind: 'original' }
    case 'auto':
      return choice.kind === 'original' ? { kind: 'auto-seen' } : choice
  }
}

export function choiceAllowsTranslation(choice: TranslationChoice): boolean {
  return choice.kind !== 'original'
}
