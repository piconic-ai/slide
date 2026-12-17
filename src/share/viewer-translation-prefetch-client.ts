import { TEXT_REQUEST } from '../pages/translation'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  askableSentences,
  pageAndTotal,
  pagesToPrefetch,
  textAnswer,
  translatedId,
} from './viewer-translation-prefetch'
import type { createTranslationSource } from './viewer-translation-source-client'

/** How long the slides have to answer for a page before it is left. */
const TEXT_WAIT_MS = 3000

export type PrefetchOptions = Readonly<{
  target: Lang
  caps: ReceiveCaps
  /** True while the reader reads in the vertical screen: nothing is asked for then. */
  paused: () => boolean
  source: Pick<ReturnType<typeof createTranslationSource>, 'answered' | 'get'>
}>

/**
 * Translates the pages after the one on screen, once that one is translated
 * (F50-AC60), so that the reader finds them done. It asks the slides for
 * each page's text, one page at a time, and the service for its translation
 * as soon as the text is there, so the pages are translated side by side; the
 * answer stays in the source for the page to find when it is turned to. It
 * shows nothing and hands nothing to the slides.
 */
export function watchPrefetch(
  frame: HTMLIFrameElement,
  origin: string,
  options: PrefetchOptions,
): Readonly<{ stop: () => void; dispose: () => void }> {
  const listeners = new AbortController()
  let current: { page: number; total: number | null } | null = null
  // Which page each question of the page on screen was about.
  const pagesOfIds = new Map<string, number>()
  const waiting = new Map<string, (texts: readonly string[] | null) => void>()
  // Changes when the page on screen changes or the work stops, so that
  // work for a page left behind knows to end.
  let round = 0
  let startedRound = -1
  let running = false
  let stopped = false

  const askSlides = (page: number): Promise<readonly string[] | null> =>
    new Promise((resolve) => {
      const id = crypto.randomUUID()
      const timer = setTimeout(() => finish(null), TEXT_WAIT_MS)
      const finish = (texts: readonly string[] | null) => {
        clearTimeout(timer)
        waiting.delete(id)
        resolve(texts)
      }
      waiting.set(id, finish)
      pagesOfIds.set(id, page)
      frame.contentWindow?.postMessage({ type: TEXT_REQUEST, id, page }, origin)
    })

  // False once the page on screen changed, the work stopped or the vertical screen opened.
  const live = (mine: number) => !stopped && round === mine && !options.paused()

  const run = async (mine: number, page: number, total: number | null) => {
    running = true
    try {
      const translating: Promise<unknown>[] = []
      for (const ahead of pagesToPrefetch(page, total)) {
        if (!live(mine)) break
        const texts = await askSlides(ahead)
        // The vertical screen may have opened while the frame was answering.
        if (!live(mine)) break
        if (texts === null) continue
        const sentences = askableSentences(texts, options)
        if (sentences === null) continue
        // The page's translation is not waited for: the page after it is asked
        // for at once, so that the pages ahead are translated side by side.
        translating.push(options.source.get(sentences, true))
      }
      await Promise.all(translating)
    } finally {
      running = false
    }
  }

  const start = () => {
    if (stopped || current === null || startedRound === round) return
    startedRound = round
    void run(round, current.page, current.total)
  }

  const onPage = (told: { page: number; total: number | null }) => {
    if (current?.page !== told.page) {
      round++
      pagesOfIds.clear()
    }
    current = told
    // A pause may have ended the work for this page: the page told again starts it anew.
    if (!running) startedRound = -1
  }

  const onText = (answer: {
    id: string
    page: number
    texts: readonly string[]
  }) => {
    const waiter = waiting.get(answer.id)
    if (waiter) {
      if (answer.page === pagesOfIds.get(answer.id)) waiter(answer.texts)
      return
    }
    pagesOfIds.set(answer.id, answer.page)
    // The page on screen has nothing to translate: the pages ahead need not wait for it.
    const nothing = askableSentences(answer.texts, options) === null
    if (nothing && answer.page === current?.page) start()
  }

  const receive = (event: MessageEvent<unknown>) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    const told = pageAndTotal(event.data)
    const answer = textAnswer(event.data)
    const id = translatedId(event.data)
    if (told !== null) onPage(told)
    else if (answer !== null) onText(answer)
    else if (id !== null && pagesOfIds.get(id) === current?.page) start()
  }

  const stop = () => {
    stopped = true
    for (const finish of [...waiting.values()]) finish(null)
  }

  window.addEventListener('message', receive, { signal: listeners.signal })
  return {
    stop,
    dispose() {
      stop()
      listeners.abort()
    },
  }
}
