import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/limits'
import {
  type Pending,
  pageOfMessage,
  saysTranslated,
  sentencesToSend,
  textsOfResponse,
} from './viewer-translation'

export type ViewerTranslationOptions = Readonly<{
  /** Where this slide's sentences are posted for translation (same origin). */
  endpoint: string
  /** The reader's language. */
  target: Lang
  caps: ReceiveCaps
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
): Readonly<{ dispose: () => void }> {
  const origin = new URL(frame.dataset.origin ?? frame.src).origin
  const listeners = new AbortController()
  let pending: Pending | null = null
  let shownPage: number | null = null

  const ask = (page: number) => {
    if (shownPage !== null && shownPage !== page) {
      shownPage = null
      options.onShown(false)
    }
    pending = { id: crypto.randomUUID(), page }
    frame.contentWindow?.postMessage(
      { type: 'slide:text-request', id: pending.id },
      origin,
    )
  }

  const translate = async (request: Pending, texts: readonly string[]) => {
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
    if (pending !== request) return
    const translation = textsOfResponse(body, texts.length)
    if (translation !== null) {
      frame.contentWindow?.postMessage(
        { type: 'slide:translation', id: request.id, texts: translation },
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
      options.onShown(true)
      return
    }
    const texts = sentencesToSend(event.data, pending, options)
    if (texts !== null) void translate(pending, texts)
  }

  window.addEventListener('message', receive, { signal: listeners.signal })
  frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  return {
    dispose() {
      listeners.abort()
      pending = null
    },
  }
}
