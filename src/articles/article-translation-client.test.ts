import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { createTranslationSource } from '../share/viewer-translation-source-client'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const original = ['星  空', '月']
const translated = ['<b>Stars</b>', 'Moon']
const success = () => Response.json({ translated: true, texts: translated })

function setup(top = 400) {
  vi.useFakeTimers()
  const reply = Promise.withResolvers<Response>()
  const send = vi.fn(() => reply.promise)
  vi.stubGlobal('fetch', send)
  const screen = Object.assign(new EventTarget(), { innerHeight: 800 })
  vi.stubGlobal('window', screen)
  class Piece {
    constructor(public data: string) {}
  }
  vi.stubGlobal('Text', Piece)
  const nodes = original.map((text) => new Piece(text))
  const article = {
    held: true,
    style: { minHeight: '' },
    contains: (node: Piece) => nodes.includes(node),
    querySelectorAll: () =>
      nodes.map((firstChild) => ({ firstChild, childNodes: [firstChild] })),
    getBoundingClientRect: () => ({ top, bottom: top + 120, height: 120 }),
    hasAttribute: () => article.held,
    setAttribute() {
      this.held = true
    },
    removeAttribute() {
      this.held = false
    },
  }
  const viewer = {
    isConnected: true,
    contains: (element: unknown) => element === article,
    querySelector: () => article,
  } as unknown as Element
  let intersect: () => void
  let margin = ''
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        callback: IntersectionObserverCallback,
        options: IntersectionObserverInit,
      ) {
        margin = options.rootMargin!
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
  const source = createTranslationSource('/translate', 'en')
  const choice = createTranslationChoice()
  const start = () =>
    watchArticleTranslation(viewer, {
      source,
      choice,
      target: 'en',
      caps: { maxSentences: 40, maxSentenceChars: 1000, maxTotalChars: 1000 },
    })
  const finish = async (response: Response) => {
    reply.resolve(response)
    await vi.advanceTimersByTimeAsync(0)
  }
  const move = (next: number) => {
    top = next
    intersect()
  }
  const read = () => nodes.map((node) => node.data)
  return {
    start,
    send,
    article,
    choice,
    source,
    finish,
    move,
    read,
    nodes,
    screen,
    margin: () => margin,
  }
}

test('F50-AC109 F50-AC111: Given a distant article, When it approaches after a resize, Then only the nearby batch is held and requested', () => {
  const { start, send, move, screen, article, margin } = setup(1900)
  start()
  expect(margin()).toBe('800px 0px')
  screen.innerHeight = 900
  screen.dispatchEvent(new Event('resize'))
  expect(margin()).toBe('900px 0px')
  expect(article.held).toBe(false)
  expect(send).not.toHaveBeenCalled()
  move(1800)
  expect(article.held).toBe(true)
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith(
    '/translate',
    expect.objectContaining({
      body: JSON.stringify({ target: 'en', texts: original }),
    }),
  )
})

test('F50-AC109 F50-AC116 F50-AC117: Given a distant article, When jumping to it in original mode and resuming, Then it stays visible and only resuming requests it', () => {
  const { start, choice, send, move, article } = setup(2000)
  start()
  choice.dispatch({ kind: 'original' })
  move(100)
  expect(send).not.toHaveBeenCalled()
  choice.dispatch({ kind: 'auto' })
  expect(article.held).toBe(false)
  expect(send).toHaveBeenCalledTimes(1)
})

test('F50-AC111 F50-AC112 F50-AC113: Given a slow answer, When another translation appears, Then the original returns at four seconds and a late answer still applies', async () => {
  const { start, article, choice, finish, read } = setup()
  start()
  vi.advanceTimersByTime(2000)
  choice.dispatch({ kind: 'shown' })
  vi.advanceTimersByTime(1999)
  expect(article.held).toBe(true)
  vi.advanceTimersByTime(1)
  expect(article.held).toBe(false)
  expect(read()).toEqual(original)
  await finish(success())
  expect(read()).toEqual(translated)
  expect(article.held).toBe(false)
})

test('F50-AC115 F50-AC116 F50-AC117 F50-AC118 F50-AC119: Given a shared pending batch, When switching languages, Then literal text and height follow the choice without a second POST', async () => {
  const { source, choice, start, finish, send, read, article } = setup()
  const pending = source.get(original)
  start()
  await finish(success())
  await pending
  expect(read()).toEqual(translated)
  expect(article.style.minHeight).toBe('120px')
  expect(choice.read().kind).toBe('auto-seen')
  choice.dispatch({ kind: 'original' })
  expect(read()).toEqual(original)
  expect(article.style.minHeight).toBe('')
  choice.dispatch({ kind: 'auto' })
  expect(read()).toEqual(translated)
  expect(send).toHaveBeenCalledTimes(1)
})

test.each(['original', 'disposed', 'edited'])(
  'F50-AC113 F50-AC116: Given a pending batch, When the article becomes %s, Then a stale reply changes no text',
  async (event) => {
    const { start, choice, nodes, finish, read, article } = setup()
    const stop = start()
    if (event === 'original') choice.dispatch({ kind: 'original' })
    if (event === 'disposed') stop?.()
    if (event === 'edited') nodes[0].data = '空'
    const before = read()
    await finish(success())
    expect(read()).toEqual(before)
    expect(article.held).toBe(false)
  },
)

test.each([
  () => Response.error(),
  () => new Response(null, { status: 413 }),
  () => Response.json({ translated: false }),
  () => Response.json({ translated: true, texts: ['Star', ' '] }),
  () => Response.json({ translated: true, texts: ['Star'] }),
])(
  'F50-AC114: Given an unsuccessful response #%#, When it arrives, Then all original text is immediately visible',
  async (response) => {
    const { start, finish, read, article } = setup()
    start()
    await finish(response())
    expect(article.held).toBe(false)
    expect(read()).toEqual(original)
  },
)
