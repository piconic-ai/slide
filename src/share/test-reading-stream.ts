import { vi } from 'vitest'
import { encodeEvent } from '../translations/stream-events'
import { listenReadingTranslation } from './reading-translation-listen-client'
import { readingWindow } from './reading-window'
import { READING_TRANSLATION_POSITION_EVENT } from './viewer-translation-events'
import { createTranslationSource } from './viewer-translation-source-client'

export function reader(viewportHeight = 100) {
  vi.useFakeTimers()
  const clock = { setTimeout, clearTimeout }
  vi.stubGlobal('window', Object.assign(new EventTarget(), clock))
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: '0px' }))
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const frames: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn))
  const gate = Promise.withResolvers<Response>()
  const fetch = vi.fn((_url: string, _init: RequestInit) => gate.promise)
  vi.stubGlobal('fetch', fetch)
  const origin = 'https://deck.example'
  let top = 1
  const boxes = Array.from({ length: 10 }, (_, i) => {
    const post = vi.fn()
    const child = { postMessage: post }
    const page = i + 1
    const frame = Object.assign(new EventTarget(), {
      src: origin + '/#' + page,
      contentWindow: child,
      hasAttribute: () => false,
      removeAttribute: vi.fn(),
    })
    function report(data: unknown) {
      window.dispatchEvent(
        Object.assign(new Event('message'), { source: child, origin, data }),
      )
    }
    const box = {
      firstElementChild: frame,
      querySelector: () => frame,
      getBoundingClientRect: () => ({ height: 100, top: (1 - top) * 100 }),
      post,
      applied(id: string) {
        report({ type: 'slide:translated', id })
      },
      answer(texts = ['空']) {
        report({ type: 'slide:page', page })
        const id = post.mock.lastCall![0].id
        report({ type: 'slide:text', page, id, texts })
        return id
      },
    }
    Object.assign(frame, { parentElement: box })
    return box
  })
  const column = Object.assign(new EventTarget() as HTMLElement, {
    clientHeight: viewportHeight,
    getBoundingClientRect: () => ({ top: 0 }),
    hasAttribute: () => false,
    contains: () => true,
    querySelectorAll: () => boxes,
  })
  const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }
  const signal = new AbortController().signal
  const source = createTranslationSource('/translate', 'en', { caps, signal })
  const options = { source, target: 'en', caps } as const
  listenReadingTranslation(column, () => column, options, true)
  function move(page: number, notify = true) {
    top = page
    if (!notify) return
    const size = { count: 10, stride: 100, viewportHeight }
    const input = { ...size, scrollTop: (top - 1) * 100 }
    const detail = { ...input, range: readingWindow(input) }
    const type = READING_TRANSLATION_POSITION_EVENT
    column.dispatchEvent(new CustomEvent(type, { detail }))
  }
  function paint() {
    for (const fn of frames.splice(0)) fn()
  }
  async function finish(
    page: number,
    beforeDone = () => {},
    laterPage?: number,
  ) {
    const body = new TransformStream()
    const writer = body.writable.getWriter()
    const headers = { 'Content-Type': 'text/event-stream' }
    gate.resolve(new Response(body.readable, { headers }))
    async function translate(page: number, text: string) {
      const translated = encodeEvent({
        event: 'page',
        page,
        status: 'translated',
        source: 'ja',
        texts: [text],
      })
      await writer.write(new TextEncoder().encode(translated))
      await vi.advanceTimersByTimeAsync(0)
    }
    await translate(page, 'Sky')
    beforeDone()
    if (laterPage !== undefined) await translate(laterPage, 'Sea')
    await writer.write(new TextEncoder().encode(encodeEvent({ event: 'done' })))
    await vi.advanceTimersByTimeAsync(0)
  }
  return { boxes, fetch, gate, move, paint, finish, source }
}
