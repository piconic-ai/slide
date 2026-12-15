import {
  INITIAL_TRANSLATION_CHOICE,
  nextTranslationChoice,
  type TranslationChoice,
  type TranslationChoiceEvent,
} from './translation-choice'

export function createTranslationChoice() {
  let choice: TranslationChoice = INITIAL_TRANSLATION_CHOICE
  const listeners = new Set<(choice: TranslationChoice) => void>()
  return {
    read: () => choice,
    dispatch(event: TranslationChoiceEvent) {
      const next = nextTranslationChoice(choice, event)
      if (next === choice) return
      choice = next
      for (const listener of listeners) listener(next)
    },
    subscribe(listener: (choice: TranslationChoice) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
