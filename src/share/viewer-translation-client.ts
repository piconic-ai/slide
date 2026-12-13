import {
  LABEL_MESSAGE,
  ORIGINAL_MESSAGE,
  TEXT_REQUEST,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/limits'
import {
  type Pending,
  labelToSend,
  pageOfMessage,
  saysTranslated,
  sentencesToSend,
  textsOfResponse,
} from './viewer-translation'
import { observeFrameFullscreen } from './viewer-translation-fullscreen-client'

export type ViewerTranslationOptions = Readonly<{
  /** Where this slide's sentences are posted for translation (same origin). */
  endpoint: string
  /** The reader's language. */
  target: Lang
  label: string
  caps: ReceiveCaps
  /** True while the reader reads in the vertical screen: nothing is asked for then. */
  paused: () => boolean
  /** Told true when the page on screen is a translation, false when it stops being one. */
  onShown: (shown: boolean) => void
}>

/**
 * Translates the page the slides show, one page at a time: asks the frame
 * for the page's text, sends it to the service, and hands the answer back to
 * the frame. Returns how to stop.
 */
export function watchViewerTranslation(
  frame: HTMLIFrameElement,
  options: ViewerTranslationOptions,
): Readonly<{
  showOriginal: () => void
  resume: () => void
  dispose: () => void
}> {
  const origin = new URL(frame.dataset.origin ?? frame.src).origin
  const listeners = new AbortController()
  const answers = new Map<string, readonly string[] | null>()
  let original = false
  let pending: Pending | null = null
  let shownPage: number | null = null

  let lastLabel: string | null = null
  const sendLabel = (fullscreen: boolean) => {
    const text = labelToSend(shownPage !== null, fullscreen, options.label)
    if (lastLabel === text) return
    frame.contentWindow?.postMessage({ type: LABEL_MESSAGE, text }, origin)
    lastLabel = text
  }
  const screen = observeFrameFullscreen(frame, sendLabel)
  const setShown = (value: boolean) => {
    options.onShown(value)
    sendLabel(screen.fullscreen())
  }

  const ask = (page: number) => {
    if (original || options.paused()) return
    if (shownPage !== null && shownPage !== page) {
      shownPage = null
      setShown(false)
    }
    pending = { id: crypto.randomUUID(), page }
    frame.contentWindow?.postMessage(
      { type: TEXT_REQUEST, id: pending.id },
      origin,
    )
  }

  const translate = async (request: Pending, texts: readonly string[]) => {
    const key = JSON.stringify(texts)
    const cached = answers.get(key)
    if (cached !== undefined) {
      handOver(request, cached)
      return
    }
    let body: unknown
    try {
      const response = await fetch(options.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: options.target, texts }),
      })
      if (!response.ok) return
      body = await response.json()
    } catch {
      return
    }
    const translation = textsOfResponse(body, texts.length)
    answers.set(key, translation)
    handOver(request, translation)
  }

  const handOver = (
    request: Pending,
    translation: readonly string[] | null,
  ) => {
    if (pending === request && translation !== null && !options.paused()) {
      frame.contentWindow?.postMessage(
        { type: TRANSLATION_MESSAGE, id: request.id, texts: translation },
        origin,
      )
    }
  }

  const receive = (event: MessageEvent<unknown>) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    const page = pageOfMessage(event.data)
    if (page !== null) return ask(page)
    if (pending === null) return
    if (saysTranslated(event.data, pending)) {
      shownPage = pending.page
      // The report may come from a document made again, which has no label yet.
      lastLabel = null
      setShown(true)
      return
    }
    const texts = sentencesToSend(event.data, pending, options)
    if (texts !== null && !options.paused()) void translate(pending, texts)
  }

  window.addEventListener('message', receive, { signal: listeners.signal })
  frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  return {
    showOriginal() {
      original = true
      pending = null
      shownPage = null
      frame.contentWindow?.postMessage({ type: ORIGINAL_MESSAGE }, origin)
      setShown(false)
    },
    // The slides tell a page once, so after a pause the page on screen is asked for again.
    resume() {
      if (!original)
        frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
    },
    dispose() {
      listeners.abort()
      screen.dispose()
      pending = null
    },
  }
}
