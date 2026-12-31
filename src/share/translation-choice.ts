export type TranslationChoice =
  | { kind: 'auto-unseen' }
  | { kind: 'auto-seen' }
  /**
   * The slides, or words of theirs, may not have been seen translated: names around them
   * turn back as well (F50-AC314). Who chooses the translation again has not seen one
   * of the slides then either (F49-AC65).
   */
  | { kind: 'original'; wasSeen: boolean }

/** As much of a choice as is told to other parts of the page. */
export type ToldChoice = Readonly<{ kind: TranslationChoice['kind'] }>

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
      return choice.kind === 'original'
        ? choice
        : { kind: 'original', wasSeen: choice.kind === 'auto-seen' }
    case 'auto':
      if (choice.kind !== 'original') return choice
      return { kind: choice.wasSeen ? 'auto-seen' : 'auto-unseen' }
  }
}

export function choiceAllowsTranslation(choice: ToldChoice): boolean {
  return choice.kind !== 'original'
}
