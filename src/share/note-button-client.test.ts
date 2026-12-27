import { afterEach, expect, test, vi } from 'vitest'
import { mountNoteButton } from './note-button-client'

afterEach(() => vi.unstubAllGlobals())

/** A page with or without a note and slides, and what the observer sees of it. */
function pageWith(parts: { note: boolean; slides: boolean }) {
  const slides = {}
  const away = new Set<string>()
  const place = {
    toggleAttribute: (name: string, on: boolean) =>
      on ? away.add(name) : away.delete(name),
  }
  const doc = {
    querySelector: (selector: string) =>
      selector === '.viewer-note'
        ? parts.note && place
        : parts.slides && slides,
  } as unknown as Document
  const watched: unknown[] = []
  const disconnect = vi.fn()
  let see: (seen: { isIntersecting: boolean }[]) => void = () => {}
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof see) {
        see = callback
      }
      observe = (element: unknown) => watched.push(element)
      disconnect = disconnect
    },
  )
  const stop = mountNoteButton(doc)
  return {
    stop,
    slides,
    watched,
    disconnect,
    isAway: () => away.has('data-away'),
    see: (...seen: boolean[]) =>
      see(seen.map((isIntersecting) => ({ isIntersecting }))),
  }
}

test('F48-AC135: Given a page of slides with a note, When the slides leave the window and come back, Then the button is away meanwhile, by the last that was seen', () => {
  const page = pageWith({ note: true, slides: true })
  expect(page.watched).toEqual([page.slides])
  page.see(true)
  expect(page.isAway()).toBe(false)
  page.see(true, false)
  expect(page.isAway()).toBe(true)
  page.see(false, true)
  expect(page.isAway()).toBe(false)
  page.stop()
  expect(page.disconnect).toHaveBeenCalledOnce()
})

test.each([
  { note: false, slides: true },
  { note: true, slides: false },
])(
  'Given a page with %o, When it is mounted, Then nothing is watched',
  (parts) => {
    const page = pageWith(parts)
    expect(page.watched).toEqual([])
    page.stop()
  },
)
