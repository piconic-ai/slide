import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { createTranslationSource } from '../share/viewer-translation-source-client'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup() {
  vi.useFakeTimers()
  const screen = Object.assign(new EventTarget(), { innerHeight: 800 })
  vi.stubGlobal('window', screen)
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  class Piece {
    constructor(public data: string) {}
  }
  vi.stubGlobal('Text', Piece)
  const spans = Array.from({ length: 7 }, (_, i) => {
    const firstChild = new Piece('星' + i)
    return {
      firstChild,
      childNodes: [firstChild],
      held: false,
      hasAttribute() {
        return this.held
      },
      setAttribute() {
        this.held = true
      },
      removeAttribute() {
        this.held = false
      },
      getBoundingClientRect: () => ({ top: 100, bottom: 200 }),
    }
  })
  const article = {
    contains: () => true,
    hasAttribute: () => false,
    style: { minHeight: '' },
    querySelectorAll: () => spans,
    getBoundingClientRect: () => ({ height: 800 }),
  }
  const viewer = {
    isConnected: true,
    contains: () => true,
    querySelector: () => article,
  } as unknown as Element
  const choice = createTranslationChoice()
  const send = vi.fn<() => Promise<Response>>()
  vi.stubGlobal('fetch', send)
  const replies = Array.from({ length: 7 }, () =>
    Promise.withResolvers<Response>(),
  )
  for (const reply of replies) send.mockReturnValueOnce(reply.promise)
  const stop = watchArticleTranslation(viewer, {
    source: createTranslationSource('/translate', 'en'),
    choice,
    target: 'en',
    caps: { maxSentences: 1, maxSentenceChars: 2000, maxTotalChars: 10000 },
  })
  return {
    choice,
    screen,
    spans,
    send,
    stop,
    async reply(response: Response) {
      replies.shift()!.resolve(response)
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}

test('F50-AC110 F50-AC114 F50-AC117: Given two failures followed by success, When three more requests fail, Then remaining holds clear and requests stop until translation resumes', async () => {
  const { choice, screen, spans, send, stop, reply } = setup()
  await reply(Response.error())
  await reply(new Response(null, { status: 429 }))
  await reply(Response.json({ translated: true, texts: ['Star'] }))
  await reply(Response.json({ translated: false }))
  await reply(Response.json({ translated: true, texts: [' '] }))
  expect(send).toHaveBeenCalledTimes(6)
  expect(spans[6].held).toBe(true)
  await reply(Response.json({ translated: true, texts: ['One', 'Two'] }))
  expect(spans.every((span) => !span.held)).toBe(true)
  expect(spans.map((span) => span.firstChild.data)).toEqual([
    '星0',
    '星1',
    'Star',
    '星3',
    '星4',
    '星5',
    '星6',
  ])
  screen.dispatchEvent(new Event('resize'))
  expect(send).toHaveBeenCalledTimes(6)
  choice.dispatch({ kind: 'original' })
  expect(spans[2].firstChild.data).toBe('星2')
  choice.dispatch({ kind: 'auto' })
  expect(spans[2].firstChild.data).toBe('Star')
  expect(send).toHaveBeenCalledTimes(7)
  stop?.()
})
