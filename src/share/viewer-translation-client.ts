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
import { createStreamAhead } from './viewer-stream-ahead-client'
import {
  type Pending,
  classifySentences,
  labelToSend,
  pageOfMessage,
  saysRejected,
  saysTranslated,
} from './viewer-translation'
import { observeFrameFullscreen } from './viewer-translation-fullscreen-client'
import {
  HOLD_ANIMATION,
  HOLD_ATTRIBUTE,
  TURNED_ATTRIBUTE,
  createHold,
} from './viewer-translation-hold'
import { pageAndTotal } from './viewer-translation-prefetch'
import { watchPrefetch } from './viewer-translation-prefetch-client'
import type { createTranslationSource } from './viewer-translation-source-client'
import {
  type Display,
  displayGate,
  nextDisplay,
} from './viewer-translation-stream'

type FrameRequest = Pending & { child: Window; src: string }

export type ViewerTranslationOptions = Readonly<{
  choice: ReturnType<typeof createTranslationChoice>
  source: Pick<
    ReturnType<typeof createTranslationSource>,
    'answered' | 'get' | 'page'
  > &
    Partial<
      Pick<
        ReturnType<typeof createTranslationSource>,
        'visit' | 'reselect' | 'mainCollected'
      >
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
  onExpected?: (previouslyShown?: boolean) => void
  /** Told true while a page waits for its translation, false when the wait is over. */
  onWaiting?: (waiting: boolean) => void
  /**
   * Told true while a translation of the page on screen is asked for and not yet
   * answered or given up. Unlike `onWaiting`, it stays true after the hold has let
   * go of the frame. 'clear' also cancels a previous page's quiet time.
   */
  onTranslating?: (translating: boolean | 'clear') => void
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
  const ahead = options.stream ? createStreamAhead(options) : undefined
  let pending: FrameRequest | null = null
  let subscription: AbortController | undefined
  let lastPage: number | undefined
  let visit = 0
  let moved = false
  let blockedVisit: number | undefined
  let display: Display = { kind: 'idle' }
  let timer: ReturnType<typeof setTimeout> | undefined
  const forget = () => {
    clearTimeout(timer)
    pending = null
    subscription?.abort()
    subscription = undefined
  }
  let shownPage: number | null = null
  const attached = (request: FrameRequest) =>
    request.child === frame.contentWindow &&
    request.src === frame.src &&
    frame.isConnected !== false &&
    allowed()
  const current = (request: Pending) => pending === request && attached(pending)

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
    options.onTranslating?.(options.stream && !value ? 'clear' : value)
  }
  const release = () =>
    frame.contentWindow?.postMessage({ type: RELEASE_MESSAGE }, origin)
  const clearShown = () => {
    shownPage = null
    setShown(false)
  }
  const reset = () => {
    ahead?.stop()
    forget()
    if (options.stream) {
      display = { kind: 'idle' }
      release()
      clearShown()
    }
    hold.letGo()
    waiting(false)
  }
  const pause = () => {
    reset()
    source.mainCollected?.()
  }
  // No translation will come for the page on screen: show it as it is.
  const stop = () => {
    waiting(false)
    release()
    setShown(false)
  }
  // This page shows as it is, and the next one is still expected to be translated.
  const showAsIs = () => {
    hold.letGo()
    stop()
  }
  let turned = false

  const arm = (request: Pending) => {
    clearTimeout(timer)
    if (!('deadline' in display)) return
    timer = setTimeout(
      () => {
        if (pending !== request) return
        if (!current(request) || options.paused()) return pause()
        advance(request, { ...request, kind: 'check' })
      },
      Math.max(0, display.deadline - performance.now()),
    )
  }

  const advance = (
    request: Pending,
    event: Parameters<typeof nextDisplay>[1],
  ) => {
    const before = display
    display = nextDisplay(display, event, performance.now())
    arm(request)
    if (display === before) return false
    const gate = displayGate(display)
    options.onTranslating?.(gate)
    if (display.kind === 'extracting') {
      if (!('since' in before) || before.page !== display.page) {
        options.onWaiting?.(false)
        options.onWaiting?.(true)
      }
    } else if (gate !== true) options.onWaiting?.(false)
    if (display.kind === 'timeout') {
      blockedVisit = visit
      if (before.kind === 'extracting') ahead?.stop()
    }
    if (gate !== true && display.kind !== 'shown') {
      forget()
      release()
      clearShown()
    }
    return display.kind !== 'timeout'
  }

  const askStream = (request: FrameRequest, total: number | null) => {
    if (blockedVisit === visit) {
      ahead?.stop()
      return forget()
    }
    const previouslyShown = shownPage !== null
    if (previouslyShown) clearShown()
    options.onExpected?.(previouslyShown)
    advance(request, { ...request, kind: 'ask' })
    const extra = ahead?.start(
      request,
      total,
      () => attached(request) && !options.paused(),
    )
    request.child.postMessage(
      { type: TEXT_REQUEST, id: request.id, originalFirst: true, ...extra },
      origin,
    )
  }

  const ask = (page: number, total: number | null = null) => {
    const child = frame.contentWindow
    if (!child || frame.isConnected === false) return
    if (options.paused()) {
      if (options.stream) return pause()
      if (shownPage === null) showAsIs()
      return
    }
    if (options.stream) release()
    else if (shownPage !== null && shownPage !== page) {
      // The notice stays: a page turn does not move or blink it.
      shownPage = null
      sendLabel(screen.fullscreen())
    }
    forget()
    // Repeated reports of the same page do not permit another retry.
    if (lastPage !== undefined && lastPage !== page) {
      visit++
      moved = true
    }
    lastPage = page
    pending = { id: crypto.randomUUID(), page, child, src: frame.src }
    if (options.stream) return askStream(pending, total)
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
    const answered = source.answered(texts)
    if (!options.stream) {
      const answer = answered === undefined ? await source.get(texts) : answered
      return handOver(request, answer)
    }
    const key = JSON.stringify(texts)
    if (!advance(request, { ...request, kind: 'send', key })) return
    const generation = source.visit?.(texts, moved) ?? visit
    moved = false
    subscription = new AbortController()
    const answer =
      answered === undefined
        ? await source.page(request.page, texts, 'current', {
            normalized,
            visit: generation,
            signal: subscription.signal,
          })
        : answered
    if (pending !== request) return
    if (!current(request) || options.paused()) return pause()
    if (answer === null) {
      const kind = source.answered(texts) === null ? 'excluded' : 'failed'
      advance(request, { ...request, kind })
      return
    }
    if (!advance(request, { ...request, kind: 'apply', key })) return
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

  const receiveStream = (data: unknown, request: Pending) => {
    if (options.paused()) return pause()
    if (display.kind === 'applying') {
      if (saysRejected(data, request)) {
        blockedVisit = visit
        advance(request, { ...request, kind: 'failed' })
      } else if (
        saysTranslated(data, request) &&
        advance(request, { ...request, kind: 'shown' })
      ) {
        shownPage = request.page
        lastLabel = null
        setShown(true)
        choice.dispatch({ kind: 'shown' })
      }
      return
    }
    if (display.kind !== 'extracting') return
    const result = classifySentences(data, request, options)
    if (result.kind === 'unrelated') return
    // translate registers current synchronously, before the first await.
    if (result.kind === 'send')
      void translate(request, result.texts, result.normalized)
    else {
      const kind = result.kind === 'excluded' ? 'excluded' : 'failed'
      advance(request, { ...request, kind })
    }
    ahead?.release(request, data)
    source.mainCollected?.()
  }

  const receive = (event: MessageEvent<unknown>) => {
    if (!allowed()) return
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    if (ahead) {
      const told = pageAndTotal(event.data)
      if (told) return ask(told.page, told.total)
      if (ahead.receive(event.data)) return
    } else {
      const page = pageOfMessage(event.data)
      if (page !== null) return ask(page)
    }
    if (pending === null || !current(pending)) return
    if (options.stream) return receiveStream(event.data, pending)
    receiveLegacy(event.data, pending)
  }

  const receiveLegacy = (data: unknown, request: Pending) => {
    if (saysTranslated(data, request)) {
      if (options.paused()) return pause()
      shownPage = request.page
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
    const result = classifySentences(data, request, options)
    if (result.kind === 'unrelated') return
    if (options.paused()) return pause()
    // Nothing to translate on this page: show it, and hold the next one again.
    if (result.kind !== 'send') return showAsIs()
    void translate(request, result.texts, result.normalized)
  }

  window.addEventListener('message', receive, { signal: listeners.signal })
  // The animation of the style sheet lets go of the darkness after a while:
  // the mark goes too, so that the next page turn holds again from the start.
  frame.addEventListener(
    'animationend',
    (event) => {
      if (options.stream || event.animationName !== HOLD_ANIMATION) return
      hold.letGo()
      // The slides show again: a wait no translation answered must not outlast it.
      options.onWaiting?.(false)
    },
    { signal: listeners.signal },
  )
  const askPage = () => {
    frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  }
  if (options.stream) {
    frame.addEventListener(
      'load',
      () => {
        // A new document can still supply the first batch.
        reset()
        if (allowed() && !options.paused()) askPage()
      },
      { signal: listeners.signal },
    )
  }
  if (allowed() && !options.paused()) askPage()
  return {
    showOriginal() {
      source.mainCollected?.(true)
      ahead?.stop()
      choice.dispatch({ kind: 'original' })
      prefetch?.stop()
      prefetchStopped = true
      forget()
      display = { kind: 'idle' }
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
        moved = false
        if (options.stream) source.reselect?.()
        prefetch?.dispose()
        prefetch = startPrefetch()
        prefetchStopped = false
        hold = createHold(expected, mark)
        if (!options.stream) mark(expected)
      }
      if (!options.stream && shownPage === null) {
        hold.waiting()
        if (frame.hasAttribute(HOLD_ATTRIBUTE)) options.onExpected?.()
      }
      askPage()
    },
    dispose() {
      source.mainCollected?.(true)
      ahead?.stop()
      listeners.abort()
      prefetch?.dispose()
      screen.dispose()
      forget()
    },
  }
}
