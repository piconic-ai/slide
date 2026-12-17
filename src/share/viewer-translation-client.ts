import {
  LABEL_MESSAGE,
  ORIGINAL_MESSAGE,
  RELEASE_MESSAGE,
  TEXT_REQUEST,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import {
  type Pending,
  classifySentences,
  labelToSend,
  pageOfMessage,
  saysTranslated,
} from './viewer-translation'
import { observeFrameFullscreen } from './viewer-translation-fullscreen-client'
import {
  HOLD_ANIMATION,
  HOLD_ATTRIBUTE,
  TURNED_ATTRIBUTE,
  createHold,
} from './viewer-translation-hold'
import { watchPrefetch } from './viewer-translation-prefetch-client'
import type { createTranslationSource } from './viewer-translation-source-client'

export type ViewerTranslationOptions = Readonly<{
  choice: ReturnType<typeof createTranslationChoice>
  source: Pick<
    ReturnType<typeof createTranslationSource>,
    'answered' | 'get' | 'page'
  >
  stream?: boolean
  /** The reader's language. */
  target: Lang
  label: string
  caps: ReceiveCaps
  /** True while the reader reads in the vertical screen: nothing is asked for then. */
  paused: () => boolean
  /** Told true when the page on screen is a translation, false when it stops being one. */
  onShown: (shown: boolean) => void
  onExpected?: () => void
  /** Told true while a page waits for its translation, false when the wait is over. */
  onWaiting?: (waiting: boolean) => void
  /**
   * Told true while a translation of the page on screen is asked for and not yet
   * answered or given up. Unlike `onWaiting`, it stays true after the hold has let
   * go of the frame, for as long as the answer is on its way.
   */
  onTranslating?: (translating: boolean) => void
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
  pause: () => void
  resume: () => void
  dispose: () => void
}> {
  const origin = new URL(frame.dataset.origin ?? frame.src).origin
  const listeners = new AbortController()
  const { source, choice } = options
  const allowed = () => choiceAllowsTranslation(choice.read())
  let pending: (Pending & { child: Window; src: string }) | null = null
  let subscription: AbortController | undefined
  let lastPage: number | undefined
  let visit = 0
  const forget = () => {
    subscription?.abort()
    subscription = undefined
    pending = null
  }
  let shownPage: number | null = null
  const current = (request: Pending) =>
    pending === request &&
    pending.child === frame.contentWindow &&
    pending.src === frame.src &&
    frame.isConnected !== false &&
    allowed()

  let lastLabel: string | null = null
  const sendLabel = (fullscreen: boolean) => {
    const text = labelToSend(shownPage !== null, fullscreen, options.label)
    if (lastLabel === text) return
    frame.contentWindow?.postMessage({ type: LABEL_MESSAGE, text }, origin)
    lastLabel = text
  }
  const screen = observeFrameFullscreen(frame, sendLabel)
  const prefetchOptions = {
    target: options.target,
    caps: options.caps,
    paused: () => !allowed() || options.paused(),
    source,
  }
  const startPrefetch = () =>
    options.stream ? undefined : watchPrefetch(frame, origin, prefetchOptions)
  let prefetch = startPrefetch()
  let prefetchStopped = false
  // The server marks the frame when it expects a translation (F50-AC33).
  const expected = frame.hasAttribute(HOLD_ATTRIBUTE)
  const mark = (held: boolean) => frame.toggleAttribute(HOLD_ATTRIBUTE, held)
  let hold = createHold(expected, mark)
  const setShown = (value: boolean) => {
    options.onShown(value)
    sendLabel(screen.fullscreen())
  }
  const waiting = (value: boolean) => {
    options.onWaiting?.(value)
    options.onTranslating?.(value)
  }
  const pause = () => {
    forget()
    hold.letGo()
    waiting(false)
  }
  // No translation will come for the page on screen: show it as it is.
  const stop = () => {
    waiting(false)
    frame.contentWindow?.postMessage({ type: RELEASE_MESSAGE }, origin)
    setShown(false)
  }
  // This page shows as it is, and the next one is still expected to be translated.
  const showAsIs = () => {
    hold.letGo()
    stop()
  }
  let turned = false

  const ask = (page: number) => {
    const child = frame.contentWindow
    if (!child || frame.isConnected === false) return
    if (options.paused()) {
      if (shownPage === null) showAsIs()
      return
    }
    if (shownPage !== null && shownPage !== page) {
      // The notice stays: a page turn does not move or blink it.
      shownPage = null
      sendLabel(screen.fullscreen())
    }
    forget()
    // Repeated reports of the same page do not permit another retry.
    if (lastPage !== undefined && lastPage !== page) visit++
    lastPage = page
    pending = { id: crypto.randomUUID(), page, child, src: frame.src }
    // The page on screen is already translated when it is told again.
    if (shownPage !== page) {
      hold.waiting()
      waiting(true)
    }
    child.postMessage({ type: TEXT_REQUEST, id: pending.id }, origin)
  }

  const translate = async (
    request: Pending,
    texts: readonly string[],
    normalized: readonly string[],
  ) => {
    if (subscription) return
    const answered = source.answered(texts)
    if (answered !== undefined) return handOver(request, answered)
    if (!options.stream) return handOver(request, await source.get(texts))
    subscription = new AbortController()
    const answer = await source.page(request.page, texts, 'current', {
      normalized,
      visit,
      signal: subscription.signal,
    })
    handOver(request, answer)
  }

  const handOver = (
    request: Pending,
    translation: readonly string[] | null,
  ) => {
    if (!current(request)) return
    if (options.paused()) return pause()
    if (translation === null) return giveUp(request)
    frame.contentWindow?.postMessage(
      { type: TRANSLATION_MESSAGE, id: request.id, texts: translation },
      origin,
    )
  }

  // This page stays as it is: show it, and do not hold the pages that follow.
  const giveUp = (request: Pending) => {
    if (pending !== request) return
    hold.released()
    stop()
  }

  const receive = (event: MessageEvent<unknown>) => {
    if (!allowed()) return
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    const page = pageOfMessage(event.data)
    if (page !== null) return ask(page)
    if (pending === null || !current(pending)) return
    if (saysTranslated(event.data, pending)) {
      if (options.paused()) return pause()
      shownPage = pending.page
      // The first translation fades in; the next ones appear at once, as pages do.
      if (turned) frame.toggleAttribute(TURNED_ATTRIBUTE, true)
      turned = true
      hold.translated()
      waiting(false)
      // The report may come from a document made again, which has no label yet.
      lastLabel = null
      setShown(true)
      choice.dispatch({ kind: 'shown' })
      return
    }
    const result = classifySentences(event.data, pending, options)
    if (result.kind === 'unrelated') return
    if (options.paused()) return pause()
    // Nothing to translate on this page: show it, and hold the next one again.
    if (result.kind !== 'send') return showAsIs()
    void translate(pending, result.texts, result.normalized)
  }

  window.addEventListener('message', receive, { signal: listeners.signal })
  // The animation of the style sheet lets go of the darkness after a while:
  // the mark goes too, so that the next page turn holds again from the start.
  frame.addEventListener(
    'animationend',
    (event) => {
      if (event.animationName !== HOLD_ANIMATION) return
      hold.letGo()
      // The slides show again: a wait no translation answered must not outlast it.
      options.onWaiting?.(false)
    },
    { signal: listeners.signal },
  )
  const askPage = () => {
    frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  }
  if (allowed() && !options.paused()) askPage()
  return {
    showOriginal() {
      choice.dispatch({ kind: 'original' })
      prefetch?.stop()
      prefetchStopped = true
      forget()
      lastPage = undefined
      shownPage = null
      hold.released()
      waiting(false)
      frame.contentWindow?.postMessage({ type: ORIGINAL_MESSAGE }, origin)
      setShown(false)
    },
    pause,
    resume() {
      if (!allowed() || options.paused()) return
      if (prefetchStopped) {
        visit++
        prefetch?.dispose()
        prefetch = startPrefetch()
        prefetchStopped = false
        hold = createHold(expected, mark)
        mark(expected)
      }
      if (shownPage === null) {
        hold.waiting()
        if (frame.hasAttribute(HOLD_ATTRIBUTE)) options.onExpected?.()
      }
      askPage()
    },
    dispose() {
      listeners.abort()
      prefetch?.dispose()
      screen.dispose()
      forget()
    },
  }
}
