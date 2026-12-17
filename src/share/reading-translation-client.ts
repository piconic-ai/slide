import {
  ORIGINAL_MESSAGE,
  RELEASE_MESSAGE,
  TEXT_REQUEST,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { measureReadingPosition } from './reading-scroll-client'
import {
  READING_TRANSLATION_HOLD_MS,
  READING_TRANSLATION_STABLE_MS,
  nextReadingHold,
  nextReadingTranslation,
  readingDelay,
  readingFailureVisit,
  readingQueued,
  readingRank,
  readingRetryAction,
  readingReturn,
  readingTranslationPages,
  readingTranslationView,
  type ReadingCandidate,
  type ReadingFailure,
  type ReadingHold,
  type ReadingTranslation,
  type ReadingTranslationView,
} from './reading-translation'
import { readingWindow, type ReadingWindowInput } from './reading-window'
import {
  classifySentences,
  pageOfMessage,
  saysRejected,
  saysTranslated,
  type Pending,
} from './viewer-translation'
import { HOLD_ATTRIBUTE, HOLD_STARTED } from './viewer-translation-hold'
import type { createTranslationSource } from './viewer-translation-source-client'

const VERIFYING = 'data-verifying'
const PROBING = 'data-probing'

type Source = ReturnType<typeof createTranslationSource>
type Stream = { source: Source; measure: () => ReadingWindowInput | null }
type Options = {
  source: Source | Pick<Source, 'answered' | 'get'>
  allowsTranslation?: () => boolean
  target: Lang
  caps: ReceiveCaps
  onShown?: () => void
  now?: () => number
  schedule?: (callback: () => void, delay: number) => number
  cancel?: (timer: number) => void
}

type Range = { first: number; last: number } | null
type Entry = {
  page: number
  frame: HTMLIFrameElement
  child: Window
  src: string
  origin: string
  state: ReadingTranslation
  subscription?: {
    controller: AbortController
    candidate: ReadingCandidate
    issued: boolean
  }
  verifying: boolean
  hold: ReadingHold
  holdTimer?: number
  onLoad: () => void
}

function post(entry: Entry, message: unknown) {
  entry.child.postMessage(message, entry.origin)
}

export function measureReadingColumn(column: HTMLElement) {
  const boxes = column.querySelectorAll(':scope > .reading-page')
  const first = boxes[0]
  return first ? measureReadingPosition(column, first, boxes.length) : null
}

export function watchReadingTranslation(
  column: HTMLElement,
  options: Options,
  holdOnResume = false,
) {
  const {
    source,
    now = () => performance.now(),
    schedule = (callback: () => void, delay: number) =>
      window.setTimeout(callback, delay),
    cancel = (timer: number) => window.clearTimeout(timer),
  } = options
  const entries = new Map<number, Entry>()
  const stream: Stream | undefined =
    'onPending' in source && source.onPending
      ? { source, measure: () => measureReadingColumn(column) }
      : undefined
  const failures = new Map<number, ReadingFailure>()
  const rejected = new Map<number, 'blocked' | 'away'>()
  let lastView: ReadingTranslationView | null = null
  let view: ReadingTranslationView | null = null
  let range: Range = null
  let timer: number | undefined
  let stopped = false
  const probing = () => column.hasAttribute(PROBING)
  let wasProbing = probing()

  function current(entry: Entry, boxes?: NodeListOf<Element>) {
    return (
      entries.get(entry.page) === entry &&
      column.contains(entry.frame) &&
      entry.frame.src === entry.src &&
      entry.frame.contentWindow === entry.child &&
      (!stream ||
        (entry.frame.isConnected !== false &&
          (boxes ?? column.querySelectorAll(':scope > .reading-page'))[
            entry.page - 1
          ] === entry.frame.parentElement))
    )
  }

  function active(entry: Entry) {
    return (
      current(entry) &&
      !entry.frame.hasAttribute(VERIFYING) &&
      (!stream || (!entry.verifying && options.allowsTranslation?.() !== false))
    )
  }

  function clearHoldTimer(entry: Entry) {
    if (entry.holdTimer !== undefined) cancel(entry.holdTimer)
    delete entry.holdTimer
  }

  function updateHold(
    entry: Entry,
    event: 'page' | 'load' | 'release' | 'timeout',
  ) {
    const time = now()
    const next = nextReadingHold(entry.hold, event, time)
    if (next === entry.hold && event !== 'timeout') return
    entry.hold = next
    if (next.kind === 'visible') {
      clearHoldTimer(entry)
      entry.frame.removeAttribute(HOLD_ATTRIBUTE)
      entry.frame.removeAttribute(HOLD_STARTED)
    } else if (next.kind === 'holding') {
      entry.frame.setAttribute(HOLD_STARTED, '')
      // A resumed frame may already have a deadline from the button press.
      if (entry.holdTimer !== undefined && event !== 'timeout') return
      entry.holdTimer = schedule(() => {
        if (current(entry)) updateHold(entry, 'timeout')
      }, next.deadline - time)
    }
  }

  function release(entry: Entry) {
    updateHold(entry, 'release')
    post(entry, { type: RELEASE_MESSAGE })
  }

  function withdraw(entry: Entry) {
    const sub = entry.subscription
    if (!sub) return
    entry.state = sub.candidate
    delete entry.subscription
    sub.controller.abort()
  }

  function forget(entry: Entry) {
    withdraw(entry)
    entry.frame.removeEventListener('load', entry.onLoad)
    clearHoldTimer(entry)
    rejected.delete(entry.page)
    entries.delete(entry.page)
  }

  function askPage(entry: Entry) {
    // A cross-origin document may precede load, but starting early avoids a permanent hold if we missed it.
    if (entry.frame.contentDocument === null) updateHold(entry, 'load')
    post(entry, { type: 'slide:page-request' })
  }

  function register(page: number, frame: HTMLIFrameElement) {
    const child = frame.contentWindow
    const src = frame.src
    if (!child || !src) return
    let origin: string
    try {
      origin = new URL(src).origin
    } catch {
      return
    }
    if (!origin || origin === 'null') return
    let loaded = frame.contentDocument === null
    function onLoad() {
      // The initial about:blank document is accessible, the slide is cross-origin.
      if (!active(entry) || frame.contentDocument?.URL === 'about:blank') return
      if (loaded) {
        // Reloads may reuse both the URL and the WindowProxy.
        withdraw(entry)
        entry.state = { kind: 'waiting-page' }
        post(entry, { type: 'slide:page-request' })
      }
      loaded = true
      updateHold(entry, 'load')
    }
    const entry: Entry = {
      page,
      frame,
      child,
      src,
      origin,
      state: { kind: 'waiting-page' },
      verifying: frame.hasAttribute(VERIFYING),
      hold: frame.hasAttribute(HOLD_ATTRIBUTE)
        ? { kind: 'loading' }
        : { kind: 'visible' },
      onLoad,
    }
    entries.set(page, entry)
    frame.addEventListener('load', onLoad)
    if (!entry.verifying) askPage(entry)
  }

  function syncVerification(entry: Entry, records: MutationRecord[]) {
    const verifying = entry.frame.hasAttribute(VERIFYING)
    // Both edges can arrive in one batch.
    if (
      entry.verifying === verifying &&
      !records.some(
        (record) =>
          record.target === entry.frame && record.attributeName === VERIFYING,
      )
    )
      return
    entry.verifying = verifying
    withdraw(entry)
    entry.state = { kind: 'waiting-page' }
    if (!verifying) askPage(entry)
  }

  function sync(records: MutationRecord[] = []) {
    if (stopped) return
    const boxes = column.querySelectorAll(':scope > .reading-page')
    for (const entry of entries.values()) {
      if (
        !current(entry, boxes) ||
        boxes[entry.page - 1] !== entry.frame.parentElement
      )
        forget(entry)
      else syncVerification(entry, records)
    }
    boxes.forEach((box, index) => {
      if (!box.firstElementChild || entries.has(index + 1)) return
      const frame = box.querySelector<HTMLIFrameElement>(
        ':scope > iframe.reading-frame',
      )
      if (frame) register(index + 1, frame)
    })
    const finished = wasProbing && !probing()
    wasProbing = probing()
    if (stream && wasProbing)
      for (const entry of entries.values()) withdraw(entry)
    if (finished) {
      for (const entry of entries.values()) applyCached(entry)
      flush()
    }
  }

  function deliver(
    entry: Entry,
    request: Pending,
    texts: readonly string[] | null,
  ) {
    if (!active(entry) || entry.state !== request || (stream && probing()))
      return
    const { id, page } = request
    const candidate = entry.subscription?.candidate
    delete entry.subscription
    if (candidate && !texts && source.answered(candidate.texts) === undefined) {
      const event = { kind: 'failed', id, page, candidate } as const
      entry.state = nextReadingTranslation(entry.state, event)
      if (entry.state.kind === 'failed') rememberFailure(entry.state)
      return release(entry)
    }
    failures.delete(page)
    entry.state = nextReadingTranslation(entry.state, {
      kind: 'answer',
      id,
      page,
      texts,
    })
    if (entry.state.kind === 'applying')
      post(entry, { type: TRANSLATION_MESSAGE, id, texts: entry.state.texts })
    else release(entry)
  }

  function beforeSend(entry: Entry, stream: Stream) {
    const input = stream.measure()
    const next = input && readingTranslationView(input, view, now())
    if (
      input &&
      next === view &&
      readingRank(view, readingWindow(input), entry.page) &&
      active(entry) &&
      !probing()
    )
      return true
    withdraw(entry)
    // Do not register new demands inside the shared queue's selection loop.
    queueMicrotask(refresh)
    return false
  }

  function subscribe(
    entry: Entry,
    candidate: ReadingCandidate,
    stable: boolean,
  ) {
    const { page, texts, normalized, id } = candidate
    const rank = readingRank(view, range, page)
    if (!stream || !rank) return
    const controller = new AbortController()
    const { signal } = controller
    const pending = stream.source.joinPending(page, texts, rank, signal)
    if (!pending && !stable) return
    const request = { kind: 'waiting-answer', id, page } as const
    entry.state = request
    entry.subscription = { controller, candidate, issued: !!pending }
    const answer =
      pending ??
      stream.source.page(page, texts, rank, {
        normalized,
        visit: stream.source.visit(texts, false),
        signal,
        beforeSend: () => beforeSend(entry, stream),
      })
    void answer.then((texts) => {
      if (entry.state !== request) return
      if (probing()) withdraw(entry)
      else deliver(entry, request, texts)
    })
  }

  function send(
    entry: Entry,
    cached?: readonly string[] | null,
    stable = true,
  ) {
    const state = entry.state
    if (!readingQueued(state) || !active(entry) || probing()) return
    if (cached === undefined && state.kind === 'stream-queued')
      return subscribe(entry, state, stable)
    const { id, page, texts } = state
    const request = nextReadingTranslation(state, { kind: 'sent', id, page })
    if (request.kind !== 'waiting-answer') return
    entry.state = request
    if (cached !== undefined) deliver(entry, request, cached)
    else
      void source.get(texts).then((answer) => {
        if (probing() && entry.state === request) entry.state = state
        else deliver(entry, request, answer)
      })
  }

  function applyCached(entry: Entry) {
    if (probing()) return
    if (stream && !readingRank(view, range, entry.page)) return
    if (entry.state.kind === 'failed') {
      const { candidate } = entry.state
      if (source.answered(candidate.texts) === undefined) return
      entry.state = candidate
    }
    if (!readingQueued(entry.state)) return
    const cached = source.answered(entry.state.texts)
    if (stream || cached !== undefined) send(entry, cached, false)
  }

  const off = stream?.source.onPending?.((key) => {
    for (const entry of entries.values()) {
      const sub = entry.subscription
      if (sub && JSON.stringify(sub.candidate.texts) === key) sub.issued = true
      else if (readingQueued(entry.state)) applyCached(entry)
    }
  })

  function refresh() {
    if (stopped || !stream) return
    const input = stream.measure()
    position(
      input ? readingTranslationView(input, view, now()) : null,
      input ? readingWindow(input) : null,
    )
  }

  function flush() {
    if (stopped || !view || probing()) return
    const time = now()
    const states = Array.from(entries.values(), (entry) => entry.state)
    const remaining = stream
      ? readingDelay(view, states, time)
      : READING_TRANSLATION_STABLE_MS - (time - view.since)
    if (remaining > 0) {
      if (timer === undefined)
        timer = schedule(
          () => {
            timer = undefined
            if (stream) refresh()
            else flush()
          },
          stream ? Math.ceil(remaining) : remaining,
        )
      return
    }
    for (const page of readingTranslationPages(view, range, states, time)) {
      const entry = entries.get(page)
      if (entry) send(entry)
    }
  }

  function rememberFailure(state: ReadingFailure['state']) {
    const { page } = state
    const visit = failures.get(page)?.visit ?? 'unseen'
    failures.set(page, {
      state,
      visit: readingFailureVisit(view, view, { state, visit }),
    })
  }

  function retry(candidate: ReadingCandidate) {
    const { page, texts } = candidate
    const failure = failures.get(page)
    if (!stream || !failure) return
    const action = readingRetryAction(
      failure,
      texts,
      source.answered(texts) !== undefined,
    )
    if (action === 'keep') return
    failures.delete(page)
    if (action === 'advance') stream.source.visit(texts, true)
  }

  function revisit(entry: Entry) {
    const { page, state } = entry
    if (!active(entry)) return
    if (state.kind === 'stream-queued') return retry(state)
    if (state.kind !== 'failed' || failures.get(page)?.visit !== 'returned')
      return
    if (source.answered(state.candidate.texts) !== undefined) return
    entry.state = { kind: 'waiting-page' }
    askPage(entry)
  }

  function revisitRejected() {
    for (const [page, status] of rejected) {
      if (readingReturn(view, lastView, page)) rejected.set(page, 'away')
      if (status !== 'away' || !readingReturn(lastView, view, page)) continue
      rejected.delete(page)
      const entry = entries.get(page)
      if (!entry || !active(entry)) continue
      entry.state = { kind: 'waiting-page' }
      askPage(entry)
    }
  }

  function reconcile(changed: boolean) {
    if (view && view !== lastView) {
      revisitRejected()
      for (const failure of failures.values())
        failure.visit = readingFailureVisit(lastView, view, failure)
    }
    for (const entry of entries.values()) {
      const rank = readingRank(view, range, entry.page)
      if (!rank || (changed && !entry.subscription?.issued)) withdraw(entry)
      if (rank === 'visible') revisit(entry)
      if (rank) applyCached(entry)
    }
    if (view) lastView = view
  }

  function position(next: ReadingTranslationView | null, bounds: Range) {
    const changed = next !== view
    if (changed && timer !== undefined) {
      cancel(timer)
      timer = undefined
    }
    view = next
    range = bounds
    if (stream) reconcile(changed)
    flush()
  }

  function update(input: ReadingWindowInput & { range: Range }) {
    if (stopped) return
    position(
      readingTranslationView(input, view, now()),
      stream ? readingWindow(input) : input.range,
    )
  }

  function onPage(entry: Entry, page: number) {
    if (rejected.has(entry.page)) return
    if (page !== entry.page) {
      withdraw(entry)
      entry.state = { kind: 'waiting-page' }
      return
    }
    updateHold(entry, 'page')
    if (entry.state.kind !== 'waiting-page') return
    const id = crypto.randomUUID()
    entry.state = nextReadingTranslation(entry.state, {
      kind: 'page',
      id,
      page,
    })
    if (stream) post(entry, { type: TEXT_REQUEST, id, originalFirst: true })
    else post(entry, { type: TEXT_REQUEST, id })
  }

  function receive(event: MessageEvent<unknown>) {
    const entry = Array.from(entries.values()).find(
      (item) => item.child === event.source,
    )
    if (!entry || entry.origin !== event.origin || !active(entry)) return
    const page = pageOfMessage(event.data)
    if (page !== null) return onPage(entry, page)
    const state = entry.state
    if (state.kind === 'applying') {
      if (stream && probing()) return
      if (stream && saysRejected(event.data, state)) {
        rejected.set(entry.page, 'blocked')
        entry.state = { kind: 'original', page: entry.page }
        return
      }
      if (!saysTranslated(event.data, state)) return
      entry.state = nextReadingTranslation(state, {
        kind: 'applied',
        id: state.id,
        page: state.page,
      })
      updateHold(entry, 'release')
      options.onShown?.()
      return
    }
    if (state.kind === 'waiting-text') extract(entry, state, event.data)
  }

  function extract(
    entry: Entry,
    state: Extract<ReadingTranslation, { kind: 'waiting-text' }>,
    data: unknown,
  ) {
    const result = classifySentences(data, state, options)
    if (result.kind === 'unrelated') return
    const { id, page } = state
    if (stream && result.kind === 'send') {
      const { texts, normalized } = result
      entry.state = { kind: 'stream-queued', id, page, texts, normalized }
      retry(entry.state)
    } else {
      failures.delete(page)
      const texts = result.kind === 'send' ? result.texts : null
      entry.state = nextReadingTranslation(state, {
        kind: 'text',
        id,
        page,
        texts,
      })
    }
    if (result.kind !== 'send') {
      release(entry)
      if (stream) flush()
      return
    }
    applyCached(entry)
    flush()
  }

  const observer = new MutationObserver(sync)
  observer.observe(column, {
    childList: true,
    subtree: true,
    attributeFilter: ['src', VERIFYING, PROBING],
  })
  window.addEventListener('message', receive)
  sync()
  if (holdOnResume) {
    for (const entry of entries.values()) {
      if (entry.verifying) continue
      clearHoldTimer(entry)
      entry.frame.setAttribute(HOLD_ATTRIBUTE, '')
      entry.hold = { kind: 'loading' }
      if (entry.frame.contentDocument === null) updateHold(entry, 'load')
      else {
        // A lazy frame can stay on about:blank without any page or load event.
        entry.holdTimer = schedule(() => {
          if (current(entry)) updateHold(entry, 'release')
        }, READING_TRANSLATION_HOLD_MS)
      }
    }
  }

  function dispose() {
    if (stopped) return
    stopped = true
    failures.clear()
    off?.()
    observer.disconnect()
    window.removeEventListener('message', receive)
    if (timer !== undefined) cancel(timer)
    for (const entry of entries.values()) {
      updateHold(entry, 'release')
      forget(entry)
    }
  }

  function stop() {
    for (const entry of entries.values()) {
      if (current(entry)) post(entry, { type: ORIGINAL_MESSAGE })
    }
    dispose()
  }

  return { update, stop, dispose }
}
