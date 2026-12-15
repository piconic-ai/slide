import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { createTranslationSource } from '../share/viewer-translation-source-client'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const translated = (text: string) =>
  Response.json({ translated: true, texts: [text] })

function setup(...tops: number[]) {
  vi.useFakeTimers()
  const screen = Object.assign(new EventTarget(), { innerHeight: 800 })
  vi.stubGlobal('window', screen)
  class Piece {
    constructor(public data: string) {}
  }
  vi.stubGlobal('Text', Piece)
  class Mark {
    held = false
    hasAttribute() {
      return this.held
    }
    setAttribute() {
      this.held = true
    }
    removeAttribute() {
      this.held = false
    }
  }
  const spans = tops.map((top, i) => {
    const firstChild = new Piece('列' + i)
    return Object.assign(new Mark(), {
      top,
      firstChild,
      childNodes: [firstChild],
      getBoundingClientRect() {
        return { top: this.top, bottom: this.top + 100 }
      },
    })
  })
  const article = Object.assign(new Mark(), {
    held: true,
    style: { minHeight: '' },
    contains: (node: Piece) => spans.some((span) => span.firstChild === node),
    querySelectorAll: () => spans,
    getBoundingClientRect: () => ({ height: 3500 }),
  })
  const viewer = {
    isConnected: true,
    contains: (element: unknown) => element === article,
    querySelector: () => article,
  } as unknown as Element
  let intersect: (index: number) => void
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        callback: IntersectionObserverCallback,
        options: IntersectionObserverInit,
      ) {
        if (options.rootMargin === '0px') return
        intersect = (index) => {
          const target = spans[index]
          const entry = {
            target,
            isIntersecting: target.top >= -900 && target.top <= 1600.5,
            boundingClientRect: target.getBoundingClientRect(),
          } as unknown as IntersectionObserverEntry
          callback([entry], this as unknown as IntersectionObserver)
        }
      }
      observe() {}
      disconnect() {}
    },
  )
  const sent: string[][] = []
  const replies: Array<(response: Response) => void> = []
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).texts)
    return new Promise<Response>((resolve) => replies.push(resolve))
  })
  const choice = createTranslationChoice()
  const stop = watchArticleTranslation(viewer, {
    source: createTranslationSource('/translate', 'en'),
    choice,
    target: 'en',
    caps: { maxSentences: 1, maxSentenceChars: 2000, maxTotalChars: 10000 },
  })
  return {
    sent,
    screen,
    spans,
    choice,
    stop,
    article,
    read: () => spans.map((span) => span.firstChild.data),
    held: () => spans.map((span) => span.held),
    move(index: number, top: number) {
      spans[index].top = top
      intersect(index)
    },
    async finish(response: Response) {
      replies.shift()!(response)
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}

test('F50-AC109 F50-AC110 F50-AC111: Given visible, nearby and distant batches, When replies arrive, Then requests run one at a time in visibility, distance and document order', async () => {
  const { sent, held, finish, move } = setup(-500, -200, 300, 900, 1800)
  expect(sent).toEqual([['列2']])
  expect(held()).toEqual([true, true, true, true, false])
  await finish(translated('Two'))
  expect(sent).toEqual([['列2'], ['列1']])
  await finish(translated('One'))
  expect(sent.at(-1)).toEqual(['列3'])
  move(0, -1000)
  await finish(translated('Three'))
  expect(sent).toHaveLength(3)
  // The observer includes a fractional edge beyond the measured margin.
  move(4, 1600.5)
  expect(sent.at(-1)).toEqual(['列4'])
  await finish(translated('Four'))
  move(0, -500)
  expect(sent.at(-1)).toEqual(['列0'])
})

test('F50-AC109 F50-AC111: Given a distant batch, When several scroll events arrive in one frame, Then the first jump holds it immediately and measures it once', () => {
  const { screen, spans, held, stop } = setup(2000, 3000)
  let paint!: FrameRequestCallback
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    paint = callback
    return 1
  })
  const measure = vi.spyOn(spans[0], 'getBoundingClientRect')
  spans[0].top = 100
  screen.dispatchEvent(new Event('scroll'))
  expect(held()).toEqual([true, false])
  screen.dispatchEvent(new Event('scroll'))
  expect(measure).toHaveBeenCalledTimes(1)
  paint(0)
  spans[1].top = 500
  screen.dispatchEvent(new Event('scroll'))
  expect(held()).toEqual([true, true])
  paint(16)
  stop?.()
})

test('F50-AC112 F50-AC113: Given a queued batch, When four seconds pass from its approach, Then it releases independently and a late answer replaces the visible original', async () => {
  const { held, sent, read, finish, move } = setup(200, 2000)
  vi.advanceTimersByTime(1000)
  move(1, 1200)
  expect(sent).toHaveLength(1)
  vi.advanceTimersByTime(3000)
  expect(held()).toEqual([false, true])
  await finish(translated('First'))
  vi.advanceTimersByTime(999)
  expect(held()).toEqual([false, true])
  vi.advanceTimersByTime(1)
  move(1, 900)
  expect(held()).toEqual([false, false])
  expect(read()).toEqual(['First', '列1'])
  await finish(translated('Second'))
  expect(read()).toEqual(['First', 'Second'])
})

test.each([
  () => Response.error(),
  () => new Response(null, { status: 429 }),
  () => Response.json({ translated: false }),
  () => translated(' '),
  () => Response.json({ translated: true, texts: ['A', 'B'] }),
])(
  'F50-AC114 F50-AC115 F50-AC116: Given failure #%# in the middle, When the next batch succeeds, Then only the failed batch stays original until switching back',
  async (failure) => {
    const { finish, held, read, choice, article } = setup(100, 300, 500)
    await finish(translated('<b>First</b>'))
    await finish(failure())
    expect(held()).toEqual([false, false, true])
    await finish(translated('Third'))
    expect(read()).toEqual(['<b>First</b>', '列1', 'Third'])
    expect(article.style.minHeight).toBe('3500px')
    choice.dispatch({ kind: 'original' })
    expect(read()).toEqual(['列0', '列1', '列2'])
    expect(article.style.minHeight).toBe('')
  },
)

test('F50-AC116 F50-AC117 F50-AC118: Given original mode during a request, When resuming after a late reply, Then saved translations return and only nearby missing text is requested', async () => {
  const { sent, finish, read, held, choice } = setup(100, 400, 900, 2000)
  await finish(translated('First'))
  choice.dispatch({ kind: 'original' })
  await finish(translated('Second'))
  expect(read()).toEqual(['列0', '列1', '列2', '列3'])
  expect(held()).toEqual([false, false, false, false])
  expect(sent).toHaveLength(2)
  choice.dispatch({ kind: 'auto' })
  expect(read()).toEqual(['First', 'Second', '列2', '列3'])
  expect(sent).toEqual([['列0'], ['列1'], ['列2']])
  expect(held()).toEqual([false, false, true, false])
  vi.advanceTimersByTime(4000)
  expect(held()).toEqual([false, false, false, false])
})

test('F50-AC110 F50-AC113 F50-AC117: Given an outstanding request, When resuming and then leaving, Then no parallel request starts and no late text appears', async () => {
  const { choice, stop, finish, read, sent, held } = setup(200, 900)
  choice.dispatch({ kind: 'original' })
  choice.dispatch({ kind: 'auto' })
  expect(sent).toEqual([['列0']])
  stop?.()
  await finish(translated('First'))
  expect(read()).toEqual(['列0', '列1'])
  expect(held()).toEqual([false, false])
  expect(sent).toHaveLength(1)
})
