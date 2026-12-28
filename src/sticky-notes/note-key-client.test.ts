import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { NOTE_KEY_MESSAGE } from '../pages/note-key'
import { hearNoteKey } from './note-key-client'

class Part {
  constructor(readonly around: string) {}
  closest = (selector: string) =>
    this.around && selector.includes(this.around) ? this : null
}
const activation = { isActive: true }
const style = { visibility: 'visible' }
beforeEach(() => {
  style.visibility = 'visible'
  vi.stubGlobal('getComputedStyle', () => style)
  vi.useFakeTimers()
  activation.isActive = true
  vi.stubGlobal('Element', Part)
  vi.stubGlobal('navigator', { userActivation: activation })
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { fullscreenElement: null }),
  )
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function page() {
  const slides = {}
  const frame = {
    contentWindow: slides,
    src: 'https://content.example/v/1/index.html',
    dataset: {},
  } as unknown as HTMLIFrameElement
  const button = {}
  Object.assign(document, { activeElement: frame })
  const bring = vi.fn()
  const deafen = hearNoteKey(button as unknown as HTMLElement, frame, bring)
  return {
    bring,
    deafen,
    /** Presses a key somewhere on the page. */
    press(given: object = {}, around = '') {
      const event = new Event('keydown', { cancelable: true })
      Object.assign(event, { key: 'm', code: 'KeyM', ...given })
      Object.defineProperty(event, 'target', { value: new Part(around) })
      document.dispatchEvent(event)
      vi.advanceTimersByTime(0)
    },
    /** What some window says to the page. */
    pass(given: object = {}) {
      window.dispatchEvent(
        Object.assign(new Event('message'), {
          source: slides,
          origin: 'https://content.example',
          // What the script of the slides sends.
          data: { type: NOTE_KEY_MESSAGE },
          ...given,
        }),
      )
    },
  }
}

test('F48-AC152: Given a reader on the page or in its slides, When M is pressed, Then the sheet is brought out, on the page once the key is over', () => {
  const { bring, press, pass } = page()
  press()
  expect(bring).toHaveBeenCalledOnce()
  pass()
  expect(bring).toHaveBeenCalledTimes(2)
  const event = new Event('keydown')
  Object.assign(event, { key: 'm', code: 'KeyM' })
  document.dispatchEvent(event)
  expect(bring).toHaveBeenCalledTimes(2)
})

test.each([
  'textarea',
  'input',
  'select',
  '[contenteditable]',
  'dialog',
  '[popover]',
  'details[open]',
])(
  'F48-AC152: Given one who writes or is in something that is open (%s), When M is pressed there, Then it stays that key',
  (around) => {
    const { bring, press } = page()
    press({}, around)
    press({ key: 'n', code: 'KeyN' })
    expect(bring).not.toHaveBeenCalled()
  },
)

test('F48-AC152: Given a button that is out of sight, or slides in full screen, When M is pressed, Then nothing comes out', () => {
  const { bring, press, pass } = page()
  style.visibility = 'hidden'
  press()
  pass()
  style.visibility = 'visible'
  Object.assign(document, { fullscreenElement: {} })
  press()
  pass()
  expect(bring).not.toHaveBeenCalled()
  Object.assign(document, { fullscreenElement: null })
  press()
  expect(bring).toHaveBeenCalledOnce()
})

test('F48-AC152: Given another window, another site, or slides that say it by themselves, When the key is passed on, Then nothing comes out', () => {
  const { bring, pass } = page()
  pass({ source: {} })
  pass({ origin: 'https://other.example' })
  pass({ data: null })
  pass({ data: { type: 'slide:page', page: 2 } })
  activation.isActive = false
  pass()
  activation.isActive = true
  // Their reader has gone on to a menu of the page.
  Object.assign(document, { activeElement: {} })
  pass()
  expect(bring).not.toHaveBeenCalled()
})

test('Given a page that ends, When M is pressed, Then it is not heard any more, nor is the one before', () => {
  const { bring, deafen, press, pass } = page()
  const event = new Event('keydown')
  Object.assign(event, { key: 'm', code: 'KeyM' })
  document.dispatchEvent(event)
  deafen()
  press()
  pass()
  expect(bring).not.toHaveBeenCalled()
})
