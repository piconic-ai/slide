import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function distantArticle() {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 800 }),
  )
  class Piece {
    data = '星'
  }
  vi.stubGlobal('Text', Piece)
  const firstChild = new Piece()
  const article = {
    top: 3200,
    held: true,
    style: { minHeight: '' },
    contains: () => true,
    querySelectorAll: () => [{ firstChild, childNodes: [firstChild] }],
    getBoundingClientRect: () => ({
      top: article.top,
      bottom: article.top + 80,
    }),
    hasAttribute: () => article.held,
    setAttribute() {
      this.held = true
    },
    removeAttribute() {
      this.held = false
    },
  }
  let intersect!: () => void
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = () =>
          callback(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          )
      }
      observe() {}
      disconnect() {}
    },
  )
  const viewer = {
    isConnected: true,
    contains: () => true,
    querySelector: () => article,
  } as unknown as Element
  const get = vi.fn(() => new Promise<null>(() => {}))
  const choice = createTranslationChoice()
  const stop = watchArticleTranslation(viewer, {
    source: { answered: () => undefined, get },
    choice,
    target: 'en',
    caps: { maxSentences: 40, maxSentenceChars: 1000, maxTotalChars: 1000 },
  })
  expect(article.held).toBe(false)
  expect(get).not.toHaveBeenCalled()
  return { article, intersect: () => intersect(), get, choice, stop }
}

test('F50-AC109 F50-AC111 F50-AC112: Given an unseen article, When it jumps into view, Then it is held for at most four seconds', () => {
  const { article, intersect, get, stop } = distantArticle()
  article.top = 100
  intersect()
  expect(get).toHaveBeenCalledTimes(1)
  expect(article.held).toBe(true)
  vi.advanceTimersByTime(4000)
  expect(article.held).toBe(false)
  stop?.()
})

test('F50-AC111 F50-AC116 F50-AC117: Given an original seen on screen, When resuming translation just outside the viewport, Then it stays unhidden', () => {
  const { article, intersect, choice, get, stop } = distantArticle()
  choice.dispatch({ kind: 'original' })
  article.top = 100
  intersect()
  article.top = 900
  choice.dispatch({ kind: 'auto' })
  expect(get).toHaveBeenCalledTimes(1)
  expect(article.held).toBe(false)
  stop?.()
})

test('F50-AC109: Given a slightly distant rectangle, When the observer reports intersection twice, Then translation starts exactly once', () => {
  const { article, intersect, get, stop } = distantArticle()
  article.top = 1600.5
  intersect()
  intersect()
  expect(get).toHaveBeenCalledTimes(1)
  stop?.()
})
