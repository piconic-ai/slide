import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerText } from './viewer-text-translation-client'

afterEach(() => {
  vi.unstubAllGlobals()
})

function setup(height: number) {
  const view = new EventTarget()
  vi.stubGlobal('document', {
    title: '星空 - @owner - slide.community',
    defaultView: view,
  })
  const choice = createTranslationChoice()
  const heading = {
    textContent: '星空',
    style: { minHeight: '' },
    getBoundingClientRect: vi.fn(() => ({ height })),
    removeAttribute() {},
  }
  const viewer = {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelector: (selector: string) =>
      selector.startsWith('.viewer-title h1') ? heading : null,
  } as unknown as Element
  watchViewerText(viewer, {
    choice,
    source: {
      answered: () => ['Stars'],
      get: async () => ['Stars'],
      keep() {},
    },
    caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
    target: 'en',
  })
  return { heading, choice, view }
}

test('F50-AC119: Given a hidden heading with zero height, When a translation replaces it, Then no minimum height is set', () => {
  const { heading } = setup(0)
  expect(heading.textContent).toBe('Stars')
  expect(heading.style.minHeight).toBe('')
})

test.each(['resize', 'orientationchange'])(
  'F50-AC119: Given a translated heading, When the window fires %s, Then the minimum height clears without another measurement',
  (event) => {
    const { heading, view } = setup(67.1875)
    expect(heading.style.minHeight).toBe('67.1875px')
    view.dispatchEvent(new Event(event))
    expect(heading.style.minHeight).toBe('')
    expect(heading.getBoundingClientRect).toHaveBeenCalledTimes(1)
  },
)

test('F50-AC119: Given a translated heading, When the reader selects the original, Then the minimum height clears', () => {
  const { heading, choice } = setup(40)
  expect(heading.style.minHeight).toBe('40px')
  choice.dispatch({ kind: 'original' })
  expect(heading.textContent).toBe('星空')
  expect(heading.style.minHeight).toBe('')
})
