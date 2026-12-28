import { afterEach, expect, test, vi } from 'vitest'
import { answerSettled } from './sticky-settle'
import { bindEndCard } from './end-card-browser-client'
import type { NoteAsked } from './notes-beside-client'
import { deleteFixture } from './test-pending-delete'
import type { ViewerNote } from './viewer-list'

const view = () => ({
  setUrl: vi.fn(),
  setSlide: vi.fn(),
  setFollowing: vi.fn(),
  setLength: vi.fn(),
  setSaid: vi.fn(),
})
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
    vi.fn(),
    {
      ...view(),
      open: () => open,
      setOpen: (value) => (open = value),
      setLength,
    },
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
  // A guest has no memo to show.
  expect(memo.value).toBe('previous')
  expect(viewer.toggleAttribute).toHaveBeenLastCalledWith(
    'data-end-card-open',
    true,
  )
  const key = (key: string) =>
    Object.assign(new Event('keydown', { cancelable: true }), {
      key,
    }) as KeyboardEvent
  card.memoKey(key('Tab'))
  expect(prompt.click).not.toHaveBeenCalled()
  card.memoKey(key('a'))
  card.memoKey(key('Enter'))
  card.memoKey(key('Backspace'))
  expect(prompt.click).toHaveBeenCalledTimes(3)
  // Typing keeps the count under the memo current, even when it asks to log in.
  memo.value = '😀a'
  card.written(new Event('input', { cancelable: true }))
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
    vi.fn(),
    { ...view(), open: () => open, setOpen: (value) => (open = value) },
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

test('F48-AC124, F48-AC119: Given a signed-in reader on the last page, When they write on the card and empty it, Then the notes beside the slides are told of the note, and of its deletion the way they hear of all others, and the card hears of theirs', async () => {
  vi.useFakeTimers()
  const field = { value: 'of before' }
  const viewer = Object.assign(new EventTarget(), {
    dataset: { currentSlide: '/talk', slideTotal: '1' },
    querySelector: () => null,
    toggleAttribute: vi.fn(),
  })
  const root = {
    closest: () => viewer,
    querySelector: (selector: string) =>
      selector === 'textarea' ? field : null,
    focus: vi.fn(),
  }
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { contains: () => false } },
      querySelector: () => null,
    }),
  )
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', { href: 'https://example.org/talk' })
  const fetched = vi.fn(async (_url: string, init: RequestInit) =>
    Response.json({
      note: {
        ...JSON.parse(String(init.body)),
        id: 'one',
        kind: 'deck',
        page: 1,
        marked: false,
        createdAt: 1,
      },
    }),
  )
  vi.stubGlobal('fetch', fetched)
  const { store } = deleteFixture()
  const gone = new Set<string>()
  // The notes beside the slides tell of it.
  store.subscribe((id) => {
    if (id) gone.add(id)
    viewer.dispatchEvent(new Event('viewer-notes-changed'))
  })
  const isRemoved = (id: string) => store.isPending(id) || gone.has(id)
  const told = vi.fn()
  let beside: ViewerNote | undefined
  viewer.addEventListener('sticky-note-saved', (event) => {
    beside = (event as CustomEvent).detail.note
    told(beside!.note)
  })
  viewer.addEventListener('sticky-note-ask', (event) => {
    const { detail } = event as CustomEvent<NoteAsked>
    if ('id' in detail && detail.id === beside?.id) detail.note = beside
  })
  let open = false
  const seen = { ...view(), open: () => open }
  const card = bindEndCard(
    { url: 'https://example.org/talk', endpoint: '/notes', handle: 'alice' },
    () => root as unknown as HTMLElement,
    () => ({ ...store, isRemoved }) as never,
    { ...seen, setOpen: (value) => void (open = value) },
  )
  card.mount()
  await vi.advanceTimersByTimeAsync(1000)
  expect(open).toBe(true)
  expect(field.value).toBe('')
  field.value = 'A memo'
  card.written(new Event('input'))
  await vi.advanceTimersByTimeAsync(700)
  expect(told.mock.calls).toEqual([['A memo']])
  expect(seen.setSaid).toHaveBeenLastCalledWith('savedShort')
  const lost = vi.fn()
  viewer.addEventListener('sticky-note-gone', (event) =>
    lost((event as CustomEvent).detail),
  )
  fetched.mockResolvedValueOnce(new Response(null, { status: 204 }))
  field.value = ''
  card.written(new Event('input'))
  card.keep()
  await vi.advanceTimersByTimeAsync(0)
  expect(lost).toHaveBeenCalledExactlyOnceWith({ id: 'one' })
  const [url, init] = fetched.mock.lastCall!
  expect([init.method, url, init.body]).toEqual([
    'DELETE',
    '/api/sticky-notes/one',
    JSON.stringify({ was: 'A memo' }),
  ])

  field.value = 'Another'
  card.written(new Event('input'))
  card.keep()
  await vi.advanceTimersByTimeAsync(0)
  gone.clear()
  store.remove({ id: 'one', page: 1 })
  expect(field.value).toBe('')
  store.undo('one')
  expect(field.value).toBe('Another')
  // The connection is gone as the card is closed.
  const left = vi.fn()
  viewer.addEventListener('sticky-note-left', (event) =>
    left((event as CustomEvent).detail),
  )
  fetched.mockRejectedValue(new TypeError('offline'))
  field.value = 'Another, and more'
  card.written(new Event('input'))
  card.close()
  await vi.advanceTimersByTimeAsync(0)
  expect(left).toHaveBeenCalledExactlyOnceWith({
    sheet: { kind: 'edit', id: 'one', page: 1, was: 'Another' },
    text: 'Another, and more',
    why: 'changeError',
  })
  card.cleanup()
  store.remove({ id: 'one', page: 1 })
  expect(field.value).toBe('Another, and more')
})
