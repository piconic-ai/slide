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
  const spans = tops.map((top, i) => {
    const firstChild = new Piece('列' + i)
    return {
      top,
      firstChild,
      childNodes: [firstChild],
      getBoundingClientRect() {
        return { top: this.top, bottom: this.top + 100 }
      },
    }
  })
  const article = {
    style: { minHeight: '' },
    contains: (node: Piece) => spans.some((span) => span.firstChild === node),
    querySelectorAll: () => spans,
    getBoundingClientRect: () => ({ height: 3500 }),
  }
  const viewer = {
    isConnected: true,
    contains: (element: unknown) => element === article,
    querySelector: () => article,
  } as unknown as Element
  /** Tells of what has changed since the last frame, as a browser does. */
  class Watch {
    static open = new Set<Watch>()
    readonly told = new Map<Element, boolean | null>()
    constructor(
      readonly tell: IntersectionObserverCallback,
      readonly options: IntersectionObserverInit,
    ) {
      Watch.open.add(this)
    }
    observe(target: Element) {
      this.told.set(target, null)
    }
    disconnect() {
      Watch.open.delete(this)
    }
    frame() {
      // It includes a fractional edge beyond what is measured.
      const margin = parseFloat(this.options.rootMargin!) + 0.5
      const entries = [...this.told].flatMap(([target, was]) => {
        const { top, bottom } = target.getBoundingClientRect()
        const isIntersecting =
          top <= screen.innerHeight + margin && bottom >= -margin
        this.told.set(target, isIntersecting)
        return was === isIntersecting ? [] : [{ target, isIntersecting }]
      })
      if (entries.length)
        this.tell(
          entries as unknown as IntersectionObserverEntry[],
          this as unknown as IntersectionObserver,
        )
    }
  }
  vi.stubGlobal('IntersectionObserver', Watch)
  const frame = () => [...Watch.open].forEach((watch) => watch.frame())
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
    frame,
    move(index: number, top: number) {
      spans[index].top = top
      frame()
    },
    async finish(response: Response) {
      replies.shift()!(response)
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}

test('F50-AC109 F50-AC110 F50-AC291: Given visible, nearby and distant batches, When replies arrive, Then requests run one at a time in visibility, distance and document order, and what has none is there in its own words', async () => {
  const { sent, read, finish, move } = setup(-500, -200, 300, 900, 1800)
  expect(sent).toEqual([['列2']])
  await finish(translated('Two'))
  expect(sent).toEqual([['列2'], ['列1']])
  expect(read()).toEqual(['列0', '列1', 'Two', '列3', '列4'])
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

test('F50-AC109: Given a batch that is asked for, When the observer reports another one within a pixel of being near, once, Then that one is asked for next', async () => {
  const { sent, finish, move } = setup(300, 2000)
  move(1, 1600.5)
  expect(sent).toEqual([['列0']])
  await finish(translated('Zero'))
  expect(sent).toEqual([['列0'], ['列1']])
})

test('F50-AC109 F50-AC110: Given a batch that is near, When the one before it takes more lines and pushes it away, Then it is asked for once it is near again, also if the browser brings it back with the same frame', async () => {
  for (const isBroughtBack of [false, true]) {
    const { sent, spans, finish, frame, move, stop } = setup(300, 1500)
    frame()
    let text = '列0'
    Object.defineProperty(spans[0].firstChild, 'data', {
      get: () => text,
      set(value: string) {
        text = value
        spans[1].top = 1700
      },
    })
    await finish(translated('Zero, in many more words than before'))
    expect(sent).toEqual([['列0']])
    // As browsers do that keep what is read in its place.
    if (isBroughtBack) spans[1].top = 1500
    frame()
    expect(sent).toHaveLength(isBroughtBack ? 2 : 1)
    move(1, 1600)
    expect(sent).toEqual([['列0'], ['列1']])
    stop?.()
  }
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
    const { finish, read, choice, article } = setup(100, 300, 500)
    await finish(translated('<b>First</b>'))
    await finish(failure())
    await finish(translated('Third'))
    expect(read()).toEqual(['<b>First</b>', '列1', 'Third'])
    expect(article.style.minHeight).toBe('3500px')
    choice.dispatch({ kind: 'original' })
    expect(read()).toEqual(['列0', '列1', '列2'])
    expect(article.style.minHeight).toBe('')
  },
)

test('F50-AC116 F50-AC117 F50-AC118: Given original mode during a request, When resuming after a late reply, Then saved translations return and only nearby missing text is requested', async () => {
  const { sent, finish, read, choice } = setup(100, 400, 900, 2000)
  await finish(translated('First'))
  choice.dispatch({ kind: 'original' })
  await finish(translated('Second'))
  expect(read()).toEqual(['列0', '列1', '列2', '列3'])
  expect(sent).toHaveLength(2)
  choice.dispatch({ kind: 'auto' })
  expect(read()).toEqual(['First', 'Second', '列2', '列3'])
  expect(sent).toEqual([['列0'], ['列1'], ['列2']])
})

test('F50-AC110 F50-AC113 F50-AC117: Given an outstanding request, When resuming and then leaving, Then no parallel request starts and no late text appears', async () => {
  const { choice, stop, finish, read, sent } = setup(200, 900)
  choice.dispatch({ kind: 'original' })
  choice.dispatch({ kind: 'auto' })
  expect(sent).toEqual([['列0']])
  stop?.()
  await finish(translated('First'))
  expect(read()).toEqual(['列0', '列1'])
  expect(sent).toHaveLength(1)
})
