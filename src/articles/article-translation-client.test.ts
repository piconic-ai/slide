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
    style: { minHeight: '' },
    contains: (node: Piece) => nodes.includes(node),
    querySelectorAll: () =>
      nodes.map((firstChild) => ({ firstChild, childNodes: [firstChild] })),
    getBoundingClientRect: () => ({ top, bottom: top + 120, height: 120 }),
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
        intersect = () => callback([], this as unknown as IntersectionObserver)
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

test('F50-AC109: Given a distant article, When it approaches after a resize, Then only then is it asked for', () => {
  const { start, send, move, screen, margin } = setup(1900)
  start()
  expect(margin()).toBe('800px 0px')
  screen.innerHeight = 900
  screen.dispatchEvent(new Event('resize'))
  expect(margin()).toBe('900px 0px')
  expect(send).not.toHaveBeenCalled()
  move(1800)
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith(
    '/translate',
    expect.objectContaining({
      body: JSON.stringify({ target: 'en', texts: original }),
    }),
  )
})

test('F50-AC109 F50-AC116 F50-AC117: Given a distant article, When jumping to it in original mode and resuming, Then only resuming requests it', () => {
  const { start, choice, send, move } = setup(2000)
  start()
  choice.dispatch({ kind: 'original' })
  move(100)
  expect(send).not.toHaveBeenCalled()
  choice.dispatch({ kind: 'auto' })
  expect(send).toHaveBeenCalledTimes(1)
})

test('F50-AC109: Given an article within a pixel of being near, When the observer reports it twice, Then translation starts exactly once', () => {
  const { start, send, move } = setup(3200)
  start()
  move(1600.5)
  move(1600.5)
  expect(send).toHaveBeenCalledTimes(1)
})

test('F50-AC113 F50-AC291: Given a slow answer, When another translation appears meanwhile, Then the article is there in its own words until its answer replaces them', async () => {
  const { start, choice, finish, read } = setup()
  start()
  vi.advanceTimersByTime(5000)
  choice.dispatch({ kind: 'shown' })
  expect(read()).toEqual(original)
  await finish(success())
  expect(read()).toEqual(translated)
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
    const { start, choice, nodes, finish, read } = setup()
    const stop = start()
    if (event === 'original') choice.dispatch({ kind: 'original' })
    if (event === 'disposed') stop?.()
    if (event === 'edited') nodes[0].data = '空'
    const before = read()
    await finish(success())
    expect(read()).toEqual(before)
  },
)

test.each([
  () => Response.error(),
  () => new Response(null, { status: 413 }),
  () => Response.json({ translated: false }),
  () => Response.json({ translated: true, texts: ['Star', ' '] }),
  () => Response.json({ translated: true, texts: ['Star'] }),
])(
  'F50-AC114: Given an unsuccessful response #%#, When it arrives, Then the article stays in its own words',
  async (response) => {
    const { start, finish, read } = setup()
    start()
    await finish(response())
    expect(read()).toEqual(original)
  },
)
