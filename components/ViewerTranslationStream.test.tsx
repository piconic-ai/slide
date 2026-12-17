import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { TRANSLATION_REJECTED } from '../src/pages/translation'
import { TRANSLATION_ORIGINAL_EVENT } from '../src/share/viewer-translation-events'
import { requestSettled } from '../src/sticky-notes/sticky-settle'
import { encodeEvent } from '../src/translations/stream-events'
import { ViewerTranslation } from './ViewerTranslation'

const { mount, signals } = vi.hoisted(() => ({
  mount: vi.fn<(callback: () => void) => void>(),
  signals: [] as Array<() => unknown>,
}))
vi.mock('@barefootjs/client', async (original) => {
  const client = await original<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: mount,
    createSignal: <T,>(value: T) => {
      const pair = client.createSignal(value)
      signals.push(pair[0])
      return pair
    },
  }
})
afterEach(() => {
  signals.length = 0
  mount.mockClear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function view() {
  vi.useFakeTimers()
  const origin = 'https://slides.example'
  const post = vi.fn()
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin },
    contentWindow: { postMessage: post },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const viewer = Object.assign(new EventTarget(), {
    querySelectorAll: () => [],
    querySelector: (s: string) =>
      s === 'iframe#deck[data-share]' ? frame : null,
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { contains: () => false } },
    }),
  )
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const paint = vi.fn<(run: () => void) => number>().mockReturnValue(1)
  vi.stubGlobal('requestAnimationFrame', paint)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const reply = Promise.withResolvers<Response>()
  const fetch = vi.fn(() => reply.promise)
  // Leave the previous page in flight on the other connection.
  fetch.mockReturnValueOnce(new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetch)
  const { tree, dispose } = createRoot((dispose) => ({
    dispose,
    tree: ViewerTranslation({
      stream: true,
      expected: true,
      endpoint: '/translate',
      target: 'en',
      maxSentences: 5,
      maxSentenceChars: 20,
      maxTotalChars: 40,
      notice: 'Translated',
      pending: 'Translating…',
      original: 'Show original',
    }),
  }))
  if (!isValidElement(tree)) throw new Error('Missing notice')
  tree.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  const report = (data: object) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
      }),
    )
  function ask(page: number) {
    report({ type: 'slide:page', page })
    const message = post.mock.lastCall![0]
    expect(message).toEqual({
      type: 'slide:text-request',
      originalFirst: true,
      id: expect.any(String),
    })
    return message.id
  }
  function text(page: number, id: string) {
    report({ type: 'slide:text', id, page, texts: ['空' + page] })
    paint.mock.lastCall![0]()
  }
  text(1, ask(1))
  const id = ask(2)
  const translated = () =>
    reply.resolve(
      new Response(
        encodeEvent({
          event: 'page',
          page: 2,
          status: 'translated',
          source: 'ja',
          texts: ['Sky'],
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
    )
  return {
    ask,
    text,
    report,
    post,
    frame,
    viewer,
    dispose,
    id,
    translated,
    reply,
  }
}

test.each([
  { result: 'applied', id: 'F50-AC196' },
  { result: 'excluded', id: 'F50-AC39' },
  { result: 'rejected', id: 'F50-AC228' },
  { result: 'refused', id: 'F50-AC233' },
  { result: 'expired', id: 'F50-AC234' },
])(
  'F50-AC201 F50-AC202 F50-AC45 $id: Given two slow pages, When the current page is $result, Then its delayed notice and card wait end independently',
  async ({ result }) => {
    const v = view()
    const [row, waiting] = signals
    v.report({ type: 'slide:translated', id: v.id })
    expect(row()).not.toBe('shown')
    const settled = vi.fn()
    void requestSettled(v.viewer).then(settled)
    if (result !== 'excluded') v.text(2, v.id)
    await vi.advanceTimersByTimeAsync(599)
    expect(waiting()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(waiting()).toBe(true)
    await vi.advanceTimersByTimeAsync(4000)
    v.frame.dispatchEvent(
      Object.assign(new Event('animationend'), {
        animationName: 'translation-hold-release',
      }),
    )
    expect(waiting()).toBe(true)
    if (result === 'excluded') {
      v.report({ type: 'slide:text', page: 2, id: v.id, texts: [] })
    } else if (result === 'refused') {
      v.reply.resolve(new Response(null, { status: 429 }))
    } else if (result === 'expired') {
      await vi.advanceTimersByTimeAsync(25_399)
      expect(waiting()).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
    } else {
      v.translated()
      await vi.advanceTimersByTimeAsync(0)
      expect(v.post.mock.lastCall![0].type).toBe('slide:translation')
      v.report({ type: TRANSLATION_REJECTED, id: 'old' })
      v.report({ type: 'slide:translated', id: 'old' })
      expect(waiting()).toBe(true)
      expect(row()).not.toBe('shown')
      expect(settled).not.toHaveBeenCalled()
      const type =
        result === 'applied' ? 'slide:translated' : TRANSLATION_REJECTED
      v.report({ type, id: v.id })
    }
    await vi.advanceTimersByTimeAsync(0)
    expect(waiting()).toBe(false)
    expect(row()).toBe(result === 'applied' ? 'shown' : 'hidden')
    expect(v.frame.toggleAttribute).not.toHaveBeenCalled()
    if (result !== 'excluded') {
      await vi.advanceTimersByTimeAsync(2999)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
    }
    expect(settled).toHaveBeenCalledOnce()
    if (result === 'rejected') {
      v.report({ type: 'slide:page', page: 2 })
      expect(v.post.mock.lastCall![0].type).toBe('slide:translation-release')
      v.ask(1)
      v.ask(2)
    }
    v.dispose()
  },
)

test.each([false, true])(
  'F50-AC202: Given applying=%s, When the frame stays silent, Then the wait ends at its own deadline and ignores late replies',
  async (applying) => {
    const v = view()
    if (applying) {
      v.text(2, v.id)
      v.translated()
      await vi.advanceTimersByTimeAsync(0)
    } else {
      await vi.advanceTimersByTimeAsync(500)
      v.ask(2)
    }
    await vi.advanceTimersByTimeAsync(applying ? 29_999 : 29_499)
    expect(signals[1]()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    v.report({ type: 'slide:translated', id: v.id })
    expect(signals[1]()).toBe(false)
    expect(signals[0]()).not.toBe('shown')
    v.frame.dispatchEvent(new Event('load'))
    expect(v.post.mock.lastCall![0].type).toBe('slide:page-request')
    v.ask(3)
    document.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
    expect(vi.getTimerCount()).toBe(0)
    v.dispose()
  },
)
