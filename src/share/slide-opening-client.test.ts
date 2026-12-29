import { getEventListeners } from 'node:events'
import { afterEach, expect, test, vi } from 'vitest'
import {
  BEAT,
  CLICK,
  HOLD,
  LATE,
  LIGHT,
  LONGEST,
  OPENING,
  REST,
  WORD,
} from './slide-opening'
import { openSlides } from './slide-opening-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function open({
  reduced = false,
  navigation = 'navigate',
  stored = '',
  framed = true,
  blocked = false,
} = {}) {
  vi.useFakeTimers()
  const marks = new Map<string, string>()
  const root = {
    setAttribute: (key: string, value: string) => marks.set(key, value),
    getAttribute: (key: string) => marks.get(key) ?? null,
    removeAttribute: (key: string) => marks.delete(key),
  }
  const view = new EventTarget()
  let isWaiting = false
  // Reading the address of another origin throws, as that of the slides does.
  const frame = {
    contentWindow: {} as { location?: { href: string } },
    hasAttribute: (name: string) =>
      isWaiting && name === 'data-translation-hold',
  }
  let changed: (() => void) | null = null
  class Observer {
    constructor(callback: () => void) {
      changed = callback
    }
    observe(_: unknown, options: MutationObserverInit) {
      expect(options.attributeFilter).toEqual(['data-translation-hold'])
    }
    disconnect() {
      changed = null
    }
  }
  vi.stubGlobal('MutationObserver', Observer)
  let stage = false
  const page = Object.assign(new EventTarget(), {
    documentElement: root,
    querySelector(selector: string) {
      if (!stage) return null
      if (selector === '.slide-page > .stage') return {}
      return selector === '.stage iframe' && framed ? frame : null
    },
  })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', view)
  vi.stubGlobal('location', { pathname: '/slides/a' })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query === '(prefers-reduced-motion: reduce)',
  }))
  vi.stubGlobal('performance', {
    getEntriesByType: (type: string) =>
      type === 'navigation' ? [{ type: navigation }] : [],
  })
  vi.stubGlobal('sessionStorage', {
    getItem(key: string) {
      if (blocked) throw new Error('Storage unavailable')
      return key === 'opened-slide' ? stored : null
    },
  })
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) =>
    setTimeout(callback, 16),
  )
  openSlides()
  return {
    frame,
    state: () => root.getAttribute(OPENING),
    listeners: () => [
      ...getEventListeners(view, 'message'),
      ...getEventListeners(view, 'pointerup'),
      ...getEventListeners(view, 'pointercancel'),
      ...getEventListeners(view, 'keydown'),
      ...getEventListeners(view, 'pagehide'),
      ...getEventListeners(page, 'load'),
      ...getEventListeners(page, 'mousedown'),
      ...(changed ? [changed] : []),
    ],
    act: (type: string) => view.dispatchEvent(new Event(type)),
    waitForTranslation(wait: boolean) {
      isWaiting = wait
      changed?.()
    },
    paint() {
      vi.advanceTimersByTime(48)
      stage = true
      vi.advanceTimersByTime(32)
    },
    message(source = frame.contentWindow, type = 'slide:shown') {
      view.dispatchEvent(
        Object.assign(new Event('message'), { source, data: { type } }),
      )
    },
    load(target: { contentWindow: object } = frame) {
      const event = new Event('load')
      Object.defineProperty(event, 'target', { value: target })
      page.dispatchEvent(event)
    },
    pressOn(part: string) {
      const event = new Event('mousedown', { cancelable: true })
      const matches = (selector: string) => selector === part
      Object.defineProperty(event, 'target', { value: { matches } })
      page.dispatchEvent(event)
      return event
    },
  }
}

test('F03-AC286: Given an early slide, When the hold ends, Then it lights before the rest appears', () => {
  const page = open({ stored: '{"path":"/slides/ab","title":"Other"}' })
  expect(page.state()).toBe('blank')
  expect(page.listeners()).toHaveLength(8)
  page.paint()
  page.message()
  vi.advanceTimersByTime(HOLD - 1)
  expect(page.state()).toBe('blank')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBe('lit')
  vi.advanceTimersByTime(BEAT + LIGHT - 1)
  expect(page.state()).toBe('lit')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBe('whole')
  vi.advanceTimersByTime(REST + 19)
  expect(page.state()).toBe('whole')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
  expect(vi.getTimerCount()).toBe(0)
})

test('F03-AC286: Given a late slide of another service, which tells nothing, When its frame loads, Then the named page becomes whole', () => {
  const page = open({ blocked: true })
  page.paint()
  vi.advanceTimersByTime(LATE - 1)
  expect(page.state()).toBe('blank')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBe('named')
  page.load()
  vi.advanceTimersByTime(WORD)
  expect(page.state()).toBe('whole')
  vi.advanceTimersByTime(BEAT + LIGHT + REST + 19)
  expect(page.state()).toBe('whole')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
})

test('F03-AC286: Given slides that draw themselves long after they have loaded, When they load, Then nothing is lit before they say that they are drawn', () => {
  const page = open()
  page.paint()
  // In WebKit and Firefox their first word comes after it.
  page.load()
  page.message(undefined, 'slide:page')
  vi.advanceTimersByTime(HOLD + WORD)
  expect(page.state()).toBe('blank')
  page.message()
  expect(page.state()).toBe('lit')
})

test('F03-AC286: Given slides that wait for their translation, When they are drawn, Then they are lit once they have it', () => {
  const page = open()
  page.waitForTranslation(true)
  page.paint()
  page.message()
  vi.advanceTimersByTime(HOLD)
  expect(page.state()).toBe('blank')
  page.waitForTranslation(false)
  expect(page.state()).toBe('lit')
})

test('F03-AC287: Given slides whose translation does not come, When the longest wait ends, Then the opening finishes', () => {
  const page = open()
  page.waitForTranslation(true)
  page.paint()
  page.message()
  vi.advanceTimersByTime(LATE)
  expect(page.state()).toBe('named')
  vi.advanceTimersByTime(LONGEST - LATE)
  expect(page.state()).toBe('whole')
  vi.runAllTimers()
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
})

test('F03-AC286: Given no frame, When the hold ends, Then the slide lights without a message', () => {
  const page = open({ framed: false })
  page.paint()
  vi.advanceTimersByTime(HOLD)
  expect(page.state()).toBe('lit')
  vi.runAllTimers()
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
})

test('F03-AC286: Given other frames, When they report or load, Then only the slide can start the light', () => {
  const page = open()
  page.paint()
  page.message({})
  page.load({ contentWindow: {} })
  page.message(undefined, 'other')
  vi.advanceTimersByTime(HOLD)
  expect(page.state()).toBe('blank')
  page.message()
  expect(page.state()).toBe('lit')
})

test.each([
  ['keydown', 0],
  ['pagehide', 0],
  // A finger that moves the page.
  ['pointercancel', HOLD],
  ['keydown', HOLD + BEAT + LIGHT],
])(
  'F03-AC288: Given an opening on its way, When there is a %s after %i ms, Then all is there at once, and nothing comes after it',
  (type, ms) => {
    const page = open()
    page.paint()
    page.message()
    vi.advanceTimersByTime(ms)
    expect(page.state()).not.toBeNull()
    page.act(type)
    expect(page.state()).toBeNull()
    expect(page.listeners()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  },
)

test('F03-AC288: Given an opening on its way, When there is a press, Then what comes with it is not there before the click, and all is there right after it', () => {
  const page = open()
  page.paint()
  page.act('pointerdown')
  page.act('pointerup')
  vi.advanceTimersByTime(CLICK - 1)
  expect(page.state()).toBe('blank')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
  expect(vi.getTimerCount()).toBe(0)
})

test.each([
  ['.stage', true],
  ['.viewer-title', false],
])(
  'F03-AC288: Given slides that have the keyboard, When %s is pressed before they are there, Then they keep it: %s',
  (part, keep) => {
    const page = open()
    page.paint()
    expect(page.pressOn(part).defaultPrevented).toBe(keep)
  },
)

test('F03-AC288: Given slides that have the keyboard, When they say that a key was pressed in them, Then all is there at once, and other frames cannot say so', () => {
  const page = open()
  page.paint()
  page.message({}, 'slide:key')
  expect(page.state()).toBe('blank')
  page.message(undefined, 'slide:key')
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
})

test('F03-AC288: Given a page that is still on its way, When there is a press, Then its first picture has all of it', () => {
  const page = open()
  page.act('pointerup')
  page.paint()
  page.message()
  vi.runAllTimers()
  expect(page.state()).toBeNull()
})

test('F03-AC286: Given slides that only their author may see, When the empty frame that they are sent to loads, Then nothing is lit before they have come', () => {
  const page = open()
  page.paint()
  page.frame.contentWindow.location = { href: 'about:blank' }
  page.load()
  vi.advanceTimersByTime(HOLD + WORD)
  expect(page.state()).toBe('blank')
  delete page.frame.contentWindow.location
  page.load()
  vi.advanceTimersByTime(WORD)
  expect(page.state()).toBe('lit')
})

test('F03-AC286: Given a silent frame, When the longest wait ends, Then the opening finishes', () => {
  const page = open()
  page.paint()
  vi.advanceTimersByTime(LONGEST - 1)
  expect(page.state()).toBe('named')
  vi.advanceTimersByTime(1)
  expect(page.state()).toBe('whole')
  vi.advanceTimersByTime(BEAT + LIGHT + REST + 20)
  expect(page.state()).toBeNull()
  expect(page.listeners()).toHaveLength(0)
})

test.each([
  ['reduced motion', { reduced: true }],
  ['history traversal', { navigation: 'back_forward' }],
  ['a stored cover', { stored: '{"path":"/slides/a","title":"A"}' }],
] as const)(
  'F03-AC286: Given %s, When opening the page, Then there is no mark or listener',
  (_, options) => {
    const page = open(options)
    expect(page.state()).toBeNull()
    expect(page.listeners()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  },
)
