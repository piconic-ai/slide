import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
} from '../src/share/viewer-translation-events'
import { WordsSwitch } from './WordsSwitch'

afterEach(() => vi.unstubAllGlobals())

/** A switch over a page, which the router may put another in the place of. */
function setup() {
  let page = {}
  const main = Object.assign(new EventTarget(), { querySelector: () => page })
  vi.stubGlobal('document', {
    querySelector: (selector: string) => (selector === 'main' ? main : null),
  })
  let changed = () => {}
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        changed = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  const told: string[] = []
  main.addEventListener(READING_TRANSLATION_STATE_EVENT, (event) => {
    const { detail } = event as CustomEvent
    told.push(parseTranslationStateDetail(detail)!.choice.kind)
  })
  const { button, dispose } = createRoot((dispose) => ({
    button: WordsSwitch({ label: 'Automatic translation' }),
    dispose,
  }))
  if (!isValidElement(button)) throw new Error('Missing switch')
  return {
    told,
    press: () => button.props.onClick(),
    change: (isAnother: boolean) => {
      if (isAnother) page = {}
      changed()
    },
    dispose,
  }
}

test('F50-AC303: Given the switch of a page, When it is pressed again and again, Then the page is told each time whether it is wanted in its own words', () => {
  const { told, press, dispose } = setup()
  for (let n = 0; n < 3; n++) press()
  expect(told).toEqual(['original', 'auto-seen', 'original'])
  dispose()
})

test('F50-AC303: Given a page that is wanted in its own words, When something else comes into it, and then another page, Then only the choice for that page is begun anew', () => {
  const { told, press, change, dispose } = setup()
  press()
  change(false)
  press()
  press()
  change(true)
  press()
  expect(told).toEqual(['original', 'auto-seen', 'original', 'original'])
  dispose()
})
