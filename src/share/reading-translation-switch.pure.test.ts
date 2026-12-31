import { describe, expect, it } from 'vitest'
import { readingSwitchView } from './reading-translation-switch'
import { nextTranslationChoice } from './translation-choice'

const hidden = { button: 'hidden' }
const waiting = { button: 'shown', pressed: true, notice: false }
const translated = { button: 'shown', pressed: true, notice: true }
const original = { button: 'shown', pressed: false, notice: false }

describe.each([
  [false, false, hidden, hidden],
  [false, true, waiting, original],
  [true, false, translated, original],
  [true, true, translated, original],
] as const)(
  'readingShown=%s, everShown=%s',
  (readingShown, everShown, autoView, originalView) => {
    const history = { readingShown, everShown }

    it.each(['auto-unseen', 'auto-seen', 'original'] as const)(
      'F49-AC65: Given %s When translation is disabled Then the switch is absent',
      (choice) => {
        const view = readingSwitchView({ ...history, enabled: false, choice })
        expect(view).toEqual({ button: 'absent' })
      },
    )

    it.each(['auto-unseen', 'auto-seen'] as const)(
      'F49-AC62 F49-AC63: Given %s When translation is enabled Then the pressed switch follows viewing history and the notice follows the current reading translation',
      (choice) => {
        const view = readingSwitchView({ ...history, enabled: true, choice })
        expect(view).toEqual(autoView)
      },
    )

    it('F49-AC62 F49-AC64 F49-AC65: Given original When translation is enabled Then only readers who saw a translation get an unpressed switch without a notice', () => {
      expect(
        readingSwitchView({ ...history, enabled: true, choice: 'original' }),
      ).toEqual(originalView)
    })
  },
)

it('F49-AC62 F49-AC64: Given original after a translation When auto is reselected Then the button stays pressed before the new translation arrives', () => {
  const choice = nextTranslationChoice(
    { kind: 'original', wasSeen: true },
    { kind: 'auto' },
  )
  expect(
    readingSwitchView({
      enabled: true,
      choice: choice.kind,
      readingShown: false,
      everShown: true,
    }),
  ).toEqual(waiting)
})
