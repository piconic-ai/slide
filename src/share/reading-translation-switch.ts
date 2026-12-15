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
  if (!input.everShown && !input.readingShown) return { button: 'hidden' }
  const pressed = input.choice !== 'original'
  return { button: 'shown', pressed, notice: pressed && input.readingShown }
}
