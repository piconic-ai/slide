import { afterEach, expect, test, vi } from 'vitest'
import { bindEndCard } from './end-card-browser-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F48-AC33/38/42: Given a signed-out viewer, when events open and dismiss the card, then focus, login keys and the viewer attribute follow it', async () => {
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
  doc.dispatchEvent(new Event('fullscreenchange'))
  await vi.advanceTimersByTimeAsync(1000)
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
