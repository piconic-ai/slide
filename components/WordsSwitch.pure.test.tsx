import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from '../src/share/viewer-translation-events'
import { WordsSwitch } from './WordsSwitch'

afterEach(() => vi.unstubAllGlobals())

/** A switch over a page, which the router may put another in the place of. */
function setup() {
  const told: string[] = []
  const pageOfItsOwn = () => {
    const page = new EventTarget()
    page.addEventListener(READING_TRANSLATION_STATE_EVENT, (event) => {
      const { detail } = event as CustomEvent
      told.push(parseTranslationStateDetail(detail)!.choice.kind)
    })
    return page
  }
  let page = pageOfItsOwn()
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
  const { button, dispose } = createRoot((dispose) => ({
    button: WordsSwitch({ label: 'Automatic translation' }),
    dispose,
  }))
  if (!isValidElement(button)) throw new Error('Missing switch')
  return {
    told,
    press: () => button.props.onClick(),
    /** What a part of the page does once it is at work. */
    ask: () => main.dispatchEvent(new Event(READING_TRANSLATION_SYNC_EVENT)),
    change: (isAnother: boolean) => {
      if (isAnother) page = pageOfItsOwn()
      changed()
    },
    /** Another page is there, and nobody has been told yet. */
    move: () => {
      page = pageOfItsOwn()
    },
    /** The way back that the lists under some slides have. */
    showOriginal: () =>
      main.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT)),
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

test('F50-AC303: Given a part of the page that is at work only after the switch was pressed, When it asks, Then it is told of the choice for its page, and where there is none, nothing', () => {
  const { told, press, ask, move, dispose } = setup()
  ask()
  expect(told).toEqual([])
  press()
  ask()
  expect(told).toEqual(['original', 'original'])
  move()
  ask()
  press()
  press()
  ask()
  expect(told.slice(2)).toEqual(['original', 'auto-seen'])
  dispose()
  press()
  ask()
  expect(told.slice(4)).toEqual(['original'])
})

test('F50-AC305, F50-AC314: Given lists with a way of their own to the original, When it is pressed once and again, Then the whole page is told once, and the switch leads back from there', () => {
  const { told, press, showOriginal, dispose } = setup()
  showOriginal()
  showOriginal()
  expect(told).toEqual(['original'])
  press()
  expect(told).toEqual(['original', 'auto-seen'])
  dispose()
  showOriginal()
  expect(told).toHaveLength(2)
})
