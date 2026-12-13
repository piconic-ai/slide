import { afterEach, expect, test, vi } from 'vitest'
import { answerSettled } from './sticky-settle'
import { bindEndCard } from './end-card-browser-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F48-AC33/38/42/74: Given a signed-out viewer, when events open and dismiss the card, then focus, login keys and the viewer attribute follow it', async () => {
  vi.useFakeTimers()
  const viewer = Object.assign(new EventTarget(), {
    dataset: { currentSlide: '/talk', slideTotal: '1' },
    toggleAttribute: vi.fn(),
    querySelector: () => null,
  })
  const prompt = { click: vi.fn() }
  const memo = { value: 'previous' }
  const root = {
    closest: () => viewer,
    focus: vi.fn(),
    querySelector: (selector: string) => {
      if (selector === 'textarea') return memo
      if (selector === '[data-login-prompt="card"]') return prompt
      return null
    },
  }
  class Element {
    isConnected = true
    focus = vi.fn()
  }
  const previous = new Element()
  const doc = Object.assign(new EventTarget(), {
    documentElement: { classList: { contains: () => false } },
    activeElement: previous,
    fullscreenElement: {},
    querySelector: () => null,
  })
  const disconnect = vi.fn()
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe = vi.fn()
      disconnect = disconnect
    },
  )
  vi.stubGlobal('HTMLElement', Element)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', globalThis)
  const url = 'https://example.org/talk'
  vi.stubGlobal('location', { href: url })
  let open = false
  const setLength = vi.fn()
  const card = bindEndCard(
    { url, endpoint: null, handle: 'alice' },
    () => root as unknown as HTMLElement,
    {
      deletes: vi.fn(),
      open: () => open,
      setOpen: (value) => {
        open = value
      },
      setColor: vi.fn(),
      setReady: vi.fn(),
      setHasNote: vi.fn(),
      setSaved: vi.fn(),
      setUrl: vi.fn(),
      setSlide: vi.fn(),
      setError: vi.fn(),
    },
    vi.fn(),
    setLength,
  )
  card.mount()
  await vi.advanceTimersByTimeAsync(1000)
  expect(open).toBe(false)
  Object.assign(doc, { fullscreenElement: null })
  const save = Promise.withResolvers<void>()
  answerSettled(viewer, () => save.promise)
  doc.dispatchEvent(new Event('fullscreenchange'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(open).toBe(false)
  save.resolve()
  await vi.advanceTimersByTimeAsync(0)
  expect(open).toBe(true)
  expect(root.focus).toHaveBeenCalledOnce()
  expect(memo.value).toBe('')
  expect(viewer.toggleAttribute).toHaveBeenLastCalledWith(
    'data-end-card-open',
    true,
  )
  const key = (key: string) =>
    Object.assign(new Event('keydown', { cancelable: true }), {
      key,
    }) as KeyboardEvent
  card.memoKey(key('Tab'))
  card.colorKey(key('Tab'))
  expect(prompt.click).not.toHaveBeenCalled()
  card.memoKey(key('a'))
  card.memoKey(key('Enter'))
  card.memoKey(key('Backspace'))
  card.colorKey(key('ArrowRight'))
  expect(prompt.click).toHaveBeenCalledTimes(4)
  // Typing keeps the count under the memo current, even when it asks to log in.
  memo.value = '😀a'
  card.input(new Event('input', { cancelable: true }), 'red')
  expect(setLength).toHaveBeenLastCalledWith(2)
  doc.dispatchEvent(key('Escape'))
  expect(open).toBe(false)
  expect(previous.focus).toHaveBeenCalledOnce()
  card.cleanup()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(viewer.toggleAttribute).toHaveBeenLastCalledWith(
    'data-end-card-open',
    false,
  )
})

test('F48-AC38: Given an open end card, When reading fullscreen starts and ends, Then the card hides and opens again', async () => {
  vi.useFakeTimers()
  const classes = new Set<string>()
  const html = { classList: { contains: (name: string) => classes.has(name) } }
  let classChanged: (() => void) | undefined
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(private refresh: () => void) {}
      observe(target: unknown, options: MutationObserverInit) {
        if (
          target === html &&
          options.attributes &&
          options.attributeFilter?.includes('class')
        )
          classChanged = this.refresh
      }
      disconnect() {
        classChanged = undefined
      }
    },
  )
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: html,
      querySelector: () => null,
    }),
  )
  vi.stubGlobal('window', globalThis)
  const url = 'https://example.org/talk'
  vi.stubGlobal('location', { href: url })
  const viewer = Object.assign(new EventTarget(), {
    dataset: { currentSlide: '/talk', slideTotal: '1' },
    querySelector: () => null,
    toggleAttribute: vi.fn(),
  })
  const root = {
    closest: () => viewer,
    querySelector: () => ({}),
    focus: vi.fn(),
  }
  vi.stubGlobal('HTMLElement', class {})
  let open = false
  const card = bindEndCard(
    { url, endpoint: null, handle: 'alice' },
    () => root as unknown as HTMLElement,
    {
      deletes: vi.fn(),
      open: () => open,
      setOpen: (value) => {
        open = value
      },
      setColor: vi.fn(),
      setReady: vi.fn(),
      setHasNote: vi.fn(),
      setSaved: vi.fn(),
      setUrl: vi.fn(),
      setSlide: vi.fn(),
      setError: vi.fn(),
    },
    vi.fn(),
    vi.fn(),
  )
  card.mount()
  await vi.advanceTimersByTimeAsync(1000)
  expect(open).toBe(true)
  classes.add('reading-fullscreen')
  classChanged?.()
  await vi.advanceTimersByTimeAsync(1000)
  expect(open).toBe(false)
  classes.delete('reading-fullscreen')
  classChanged?.()
  await vi.advanceTimersByTimeAsync(1000)
  expect(open).toBe(true)
  card.cleanup()
  expect(classChanged).toBeUndefined()
})
