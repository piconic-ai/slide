import type { TranslationChoice } from './translation-choice'

export type ReadingSwitchView =
  | { button: 'absent' }
  | { button: 'hidden' }
  | { button: 'shown'; pressed: boolean; notice: boolean }

export function readingSwitchView(input: {
  enabled: boolean
  choice: TranslationChoice['kind']
  readingShown: boolean
  // The original choice loses whether either view has ever shown a translation.
  everShown: boolean
}): ReadingSwitchView {
  if (!input.enabled) return { button: 'absent' }
  switch (input.choice) {
    case 'original':
      return input.readingShown || input.everShown
        ? { button: 'shown', pressed: false, notice: false }
        : { button: 'hidden' }
    case 'auto-unseen':
    case 'auto-seen':
      return input.readingShown
        ? { button: 'shown', pressed: true, notice: true }
        : { button: 'hidden' }
  }
}
