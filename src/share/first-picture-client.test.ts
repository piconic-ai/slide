import { getEventListeners } from 'node:events'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { LONGEST_MS, showFirstPicture } from './first-picture-client'
import { WORD_MS } from './slides-drawn-client'
import { FADE_MS, WORDS_KEPT, WORDS_MS } from './slides-first'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function open({ isFramed = true, hasCome = true, areKept = false } = {}) {
  const marks = new Map<string, string>()
  const view = new EventTarget()
  // Reading the address of another origin throws, as that of the slides does.
  const frame = {
    contentWindow: {} as { location?: { href: string } },
    hasAttribute: (name: string) => areKept && name === WORDS_KEPT,
  }
  const page = Object.assign(new EventTarget(), {
    documentElement: {
      hasAttribute: (name: string) => marks.has(name),
      setAttribute: (name: string, value: string) => marks.set(name, value),
      removeAttribute: (name: string) => marks.delete(name),
    },
    querySelector: (selector: string) =>
      ({
        '.stage > iframe': isFramed ? frame : null,
        '.first-picture': { complete: hasCome },
      })[selector],
  })
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', page)
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) =>
    setTimeout(draw, 16),
  )
  showFirstPicture()
  const at = (type: string, target: object) => {
    const event = new Event(type, { cancelable: true })
    Object.defineProperty(event, 'target', { value: target })
    page.dispatchEvent(event)
    return event
  }
  return {
    frame,
    isSeen: () => marks.get('data-first-picture') === '',
    isFading: () => marks.get('data-first-picture') === 'going',
    removeMark: () => marks.delete('data-first-picture'),
    isOver: () =>
      marks.size === 0 &&
      vi.getTimerCount() === 0 &&
      [
        ...getEventListeners(view, 'message'),
        ...getEventListeners(page, 'load'),
        ...getEventListeners(page, 'error'),
        ...getEventListeners(page, 'click'),
        ...getEventListeners(page, 'mousedown'),
        ...getEventListeners(page, 'reading-translation-state'),
      ].length === 0,
    tell: (type: string, source: object = frame.contentWindow, page = 1) =>
      view.dispatchEvent(
        Object.assign(new Event('message'), { source, data: { type, page } }),
      ),
    load: (target: object = frame) => at('load', target),
    choose: (kind: string) =>
      page.dispatchEvent(
        new CustomEvent('reading-translation-state', { detail: { kind } }),
      ),
    fail: (part: string) =>
      at('error', { matches: (selector: string) => selector === part }),
    /** Whether the focus stays where it was as well. */
    press(part: string) {
      const target = { matches: (selector: string) => selector === part }
      const { defaultPrevented } = at('mousedown', target)
      at('click', target)
      return defaultPrevented
    },
    /** Two pictures later. */
    draw: () => vi.advanceTimersByTime(32),
  }
}

test('F03-AC290: Given slides on their way, When they have drawn something, Then the picture of their first page is there until that is seen', () => {
  const page = open()
  expect(page.isSeen()).toBe(true)
  page.tell('slide:page')
  page.tell('slide:shown')
  vi.advanceTimersByTime(16)
  expect(page.isSeen()).toBe(true)
  page.draw()
  expect(page.isSeen()).toBe(false)
  expect(page.isFading()).toBe(true)
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test('F50-AC301: Given slides whose words came with the page in the language of the reader, When they have drawn their own, Then the picture stays until they are translated', () => {
  const page = open({ areKept: true })
  page.tell('slide:shown')
  vi.advanceTimersByTime(WORDS_MS - 1)
  expect(page.isSeen()).toBe(true)
  page.tell('slide:translated')
  page.draw()
  expect(page.isSeen()).toBe(false)
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test('F50-AC301, F03-AC290: Given such slides, When they are drawn before the picture has come, Then it does not come over them', () => {
  const page = open({ areKept: true, hasCome: false })
  page.tell('slide:shown')
  expect(page.isOver()).toBe(true)
})

test('F50-AC301: Given such slides that say other words than were kept, When they are not translated for a while, Then the picture gives way to what they have drawn', () => {
  const page = open({ areKept: true })
  page.tell('slide:shown')
  vi.advanceTimersByTime(WORDS_MS)
  page.draw()
  expect(page.isSeen()).toBe(false)
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test('F50-AC301: Given such slides that are drawn just before the picture would go by itself, When they are translated a moment after that, Then it stays until then', () => {
  const page = open({ areKept: true })
  vi.advanceTimersByTime(LONGEST_MS - 100)
  page.tell('slide:shown')
  vi.advanceTimersByTime(WORDS_MS - 100)
  expect(page.isSeen()).toBe(true)
  page.tell('slide:translated')
  page.draw()
  expect(page.isSeen()).toBe(false)
})

test('F50-AC301: Given such slides that are translated before there is anything of them to be seen, When they are drawn, Then the picture stays until that, and no longer', () => {
  const page = open({ areKept: true })
  page.tell('slide:translated')
  page.draw()
  expect(page.isSeen()).toBe(true)
  page.tell('slide:shown')
  page.draw()
  expect(page.isSeen()).toBe(false)
})

test('F50-AC301: Given such slides that are not translated, When they say again that they are drawn, Then the picture stays no longer for that', () => {
  const page = open({ areKept: true })
  page.tell('slide:shown')
  vi.advanceTimersByTime(WORDS_MS - 100)
  page.tell('slide:shown')
  expect(page.isSeen()).toBe(true)
  vi.advanceTimersByTime(100)
  page.draw()
  expect(page.isSeen()).toBe(false)
})

test('F50-AC301: Given a picture in the language of the reader, When they ask for the original before the slides are there, Then the picture goes, and not for any other choice', () => {
  const page = open({ areKept: true })
  page.choose('auto')
  page.draw()
  expect(page.isSeen()).toBe(true)
  page.choose('original')
  page.draw()
  expect(page.isSeen()).toBe(false)
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test('F50-AC301, F03-AC290: Given such slides, When the reader turns them or presses the picture first, Then it does not wait for the translation', () => {
  for (const act of [
    (page: ReturnType<typeof open>) => page.tell('slide:page', undefined, 2),
    (page: ReturnType<typeof open>) => page.press('.first-picture'),
  ]) {
    const page = open({ areKept: true })
    page.tell('slide:shown')
    act(page)
    page.draw()
    expect(page.isSeen()).toBe(false)
    vi.advanceTimersByTime(FADE_MS)
    expect(page.isOver()).toBe(true)
  }
})

test('F03-AC290: Given a picture that is still on its way itself, When the slides are drawn, Then it does not come over them any more', () => {
  const page = open({ hasCome: false })
  page.tell('slide:shown')
  expect(page.isOver()).toBe(true)
})

test('F03-AC290: Given a picture that does not come, When the browser gives it up, Then it does not lie unseen over the slides, and another that fails changes nothing', () => {
  const page = open()
  page.fail('.author-face')
  page.draw()
  expect(page.isSeen()).toBe(true)
  page.fail('.first-picture')
  page.draw()
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test('F03-AC290: Given a cover that a list was left by, which stands there instead, When the slides are drawn, Then the picture is not seen for that', () => {
  const page = open()
  page.removeMark()
  page.tell('slide:shown')
  page.draw()
  expect(page.isOver()).toBe(true)
})

test('F03-AC290: Given slides that draw themselves long after their frame has loaded, When it loads, Then the picture stays until these say that they are drawn', () => {
  const page = open()
  // In WebKit and Firefox their first word comes after it.
  page.load()
  page.tell('slide:page')
  vi.advanceTimersByTime(WORD_MS)
  page.draw()
  expect(page.isSeen()).toBe(true)
  page.tell('slide:shown')
  page.draw()
  expect(page.isSeen()).toBe(false)
})

test('F03-AC290: Given slides that tell nothing, as they are too large for the script of the service, When their frame has loaded, Then the picture gives way to it', () => {
  const page = open()
  page.load()
  vi.advanceTimersByTime(WORD_MS - 1)
  expect(page.isSeen()).toBe(true)
  vi.advanceTimersByTime(1)
  page.draw()
  expect(page.isSeen()).toBe(false)
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test('F03-AC290: Given other frames and the empty one that slides are sent to, When they load or say that they are drawn, or translated as those of an article are, Then the picture stays', () => {
  const page = open()
  page.tell('slide:shown', {})
  page.tell('slide:translated', {})
  page.load({})
  page.frame.contentWindow.location = { href: 'about:blank' }
  page.load()
  vi.advanceTimersByTime(WORD_MS)
  page.draw()
  expect(page.isSeen()).toBe(true)
})

test('F03-AC290: Given slides that have the keys and nothing to be seen yet, When they are turned, Then the picture of their first page is gone, and not when others are', () => {
  const page = open()
  page.tell('slide:page')
  page.tell('slide:page', {}, 2)
  page.draw()
  expect(page.isSeen()).toBe(true)
  page.tell('slide:page', page.frame.contentWindow, 2)
  page.draw()
  expect(page.isSeen()).toBe(false)
  vi.advanceTimersByTime(FADE_MS)
  expect(page.isOver()).toBe(true)
})

test.each([
  ['.first-picture', false],
  ['.viewer-title', true],
])(
  'F03-AC290: Given the picture, When %s is pressed, Then it is still there: %s, and if not the slides keep the keys',
  (part, isThere) => {
    const page = open()
    expect(page.press(part)).toBe(!isThere)
    page.draw()
    expect(page.isSeen()).toBe(isThere)
  },
)

test('F03-AC290: Given slides that never say anything, or a page without a frame, When eight seconds are over, Then the picture is gone', () => {
  for (const isFramed of [true, false]) {
    const page = open({ isFramed })
    vi.advanceTimersByTime(LONGEST_MS - 1)
    expect(page.isSeen()).toBe(true)
    vi.advanceTimersByTime(1)
    page.draw()
    expect(page.isSeen()).toBe(false)
    vi.advanceTimersByTime(FADE_MS)
    expect(page.isOver()).toBe(true)
  }
})
