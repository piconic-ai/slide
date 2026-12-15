import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import {
  watchReadingTitle,
  watchViewerText,
} from './viewer-text-translation-client'
import { HOLD_ANIMATION, HOLD_ATTRIBUTE } from './viewer-translation-hold'
import { createTranslationSource } from './viewer-translation-source-client'

const original = '冬の星空 - @観察 🌙'
const translated = '<b>Winter sky</b> 🌙'
const suffix = ' - @owner - slide.community'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(held = true) {
  vi.useFakeTimers()
  const reply = Promise.withResolvers<Response>()
  const send = vi.fn(() => reply.promise)
  vi.stubGlobal('fetch', send)
  vi.stubGlobal('document', { title: original + suffix })
  let notify = () => {}
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(private callback: () => void) {}
      observe() {
        notify = this.callback
      }
      disconnect() {
        notify = () => {}
      }
    },
  )
  const heading = Object.assign(new EventTarget(), {
    textContent: original,
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ height: 24 }),
    getAnimations: (): Pick<
      CSSAnimation,
      'animationName' | 'playState'
    >[] => [],
    hasAttribute: (name: string) => name === HOLD_ATTRIBUTE && held,
    removeAttribute(name: string) {
      if (name === HOLD_ATTRIBUTE) held = false
    },
  })
  const viewer = {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelector: (selector: string) =>
      selector === '.viewer-title h1' ||
      (held && selector === `.viewer-title h1[${HOLD_ATTRIBUTE}]`)
        ? heading
        : null,
  } as unknown as Element
  const reading = {
    style: { visibility: '' },
    closest: () => viewer,
    textContent: original,
  }
  const mount = () =>
    watchReadingTitle(reading as unknown as HTMLElement, (text) => {
      reading.textContent = text
    })
  const choice = createTranslationChoice()
  const stop = watchViewerText(viewer, {
    source: createTranslationSource('/translate', 'en'),
    choice,
    caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
    target: 'en',
  })
  const answer = async () => {
    reply.resolve(Response.json({ translated: true, texts: [translated] }))
    await vi.advanceTimersByTimeAsync(0)
  }
  const read = () => {
    // Deliver the heading mutations together, as before the next paint.
    notify()
    return [reading.textContent, heading.textContent, document.title]
  }
  return { mount, stop, choice, send, heading, reading, answer, read }
}

test.each(['before', 'after'])(
  'F50-AC97 F50-AC115 F50-AC116 F50-AC117 F50-AC118: Given a header mounted %s the answer, When switching to original and back, Then all three titles share one literal answer and restore the full text',
  async (when) => {
    const v = setup()
    if (when === 'after') await v.answer()
    const unmount = v.mount()
    if (when === 'before') {
      expect(v.reading.style.visibility).toBe('hidden')
      await v.answer()
    }
    const titles = [translated, translated, translated + suffix]
    expect(v.read()).toEqual(titles)
    expect(v.reading.style.visibility).toBe('')
    v.choice.dispatch({ kind: 'original' })
    expect(v.read()).toEqual([original, original, original + suffix])
    v.choice.dispatch({ kind: 'auto' })
    expect(v.read()).toEqual(titles)
    expect(v.send).toHaveBeenCalledTimes(1)
    unmount?.()
    v.choice.dispatch({ kind: 'original' })
    expect(v.read()[0]).toBe(translated)
    v.stop?.()
  },
)

test('F50-AC116 F50-AC117: Given a pending title, When original is chosen before the answer, Then the header stays original until automatic translation resumes', async () => {
  const v = setup()
  v.mount()
  v.choice.dispatch({ kind: 'original' })
  await v.answer()
  expect(v.read()).toEqual([original, original, original + suffix])
  expect(v.reading.style.visibility).toBe('')
  v.choice.dispatch({ kind: 'auto' })
  expect(v.read()[0]).toBe(translated)
  expect(v.send).toHaveBeenCalledTimes(1)
})

test('F50-AC97 F50-AC112 F50-AC113: Given a pending title, When the heading CSS deadline passes, Then the header reveals the original and accepts the late answer', async () => {
  const v = setup()
  v.mount()
  v.heading.dispatchEvent(
    Object.assign(new Event('animationend'), { animationName: HOLD_ANIMATION }),
  )
  expect(v.reading.style.visibility).toBe('')
  expect(v.read()[0]).toBe(original)
  await v.answer()
  expect(v.read()[0]).toBe(translated)
})

test('F50-AC97 F50-AC112: Given a finished hold animation, When the header mounts before the timer fires, Then the original is already visible', () => {
  const v = setup()
  v.heading.getAnimations = () => [
    { animationName: HOLD_ANIMATION, playState: 'finished' },
  ]
  v.mount()
  expect(v.reading.textContent).toBe(original)
  expect(v.reading.style.visibility).toBe('')
})

test('F50-AC97 F50-AC111: Given no global CSSAnimation constructor, When the header mounts during the hold, Then it hides the original until the answer arrives', async () => {
  vi.stubGlobal('CSSAnimation', undefined)
  const v = setup()
  v.heading.getAnimations = () => [
    { animationName: HOLD_ANIMATION, playState: 'running' },
  ]
  v.mount()
  expect(v.reading.style.visibility).toBe('hidden')
  await v.answer()
  expect(v.read()[0]).toBe(translated)
  expect(v.reading.style.visibility).toBe('')
})

test('F50-AC98 F50-AC102 F50-AC103: Given an unmarked heading, When the header mounts, Then it shows the original without requesting a translation', () => {
  const v = setup(false)
  v.mount()
  expect(v.read()[0]).toBe(original)
  expect(v.reading.style.visibility).toBe('')
  expect(v.send).not.toHaveBeenCalled()
})
