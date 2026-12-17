import {
  ORIGINAL_MESSAGE,
  RELEASE_MESSAGE,
  TEXT_REQUEST,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  READING_TRANSLATION_HOLD_MS,
  READING_TRANSLATION_STABLE_MS,
  nextReadingHold,
  nextReadingTranslation,
  readingDelay,
  readingRank,
  readingReturn,
  readingTranslationPages,
  readingTranslationView,
  type ReadingCandidate,
  type ReadingHold,
  type ReadingTranslation,
  type ReadingTranslationView,
} from './reading-translation'
import { readingWindow, type ReadingWindowInput } from './reading-window'
import {
  classifySentences,
  pageOfMessage,
  saysTranslated,
  type Pending,
} from './viewer-translation'
import { HOLD_ATTRIBUTE, HOLD_STARTED } from './viewer-translation-hold'
import type { createTranslationSource } from './viewer-translation-source-client'

const VERIFYING = 'data-verifying'
const PROBING = 'data-probing'

type Source = ReturnType<typeof createTranslationSource>
type Options = {
  source: Source | Pick<Source, 'answered' | 'get'>
  measure?: () => ReadingWindowInput | null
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
  const stream = 'onPending' in source && source.onPending ? source : undefined
  const history = new Map<number, string>()
  const returning = new Set<number>()
  let lastView: ReadingTranslationView | null = null
  let view: ReadingTranslationView | null = null
  let range: Range = null
  let timer: number | undefined
  let stopped = false
  const probing = () => column.hasAttribute(PROBING)
  let wasProbing = probing()

  function current(entry: Entry) {
    return (
      entries.get(entry.page) === entry &&
      column.contains(entry.frame) &&
      entry.frame.src === entry.src &&
      entry.frame.contentWindow === entry.child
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
      if (
        !current(entry) ||
        frame.hasAttribute(VERIFYING) ||
        frame.contentDocument?.URL === 'about:blank'
      )
        return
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
        !current(entry) ||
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
    if (
      !current(entry) ||
      entry.state !== request ||
      entry.frame.hasAttribute(VERIFYING)
    )
      return
    const { id, page } = request
    const candidate = entry.subscription?.candidate
    delete entry.subscription
    if (candidate && !texts && source.answered(candidate.texts) === undefined) {
      const event = { kind: 'failed', id, page, candidate } as const
      entry.state = nextReadingTranslation(entry.state, event)
      return release(entry)
    }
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

  function beforeSend(entry: Entry) {
    const input = options.measure?.()
    const next = input && readingTranslationView(input, view, now())
    if (
      input &&
      next === view &&
      readingRank(view, readingWindow(input), entry.page) &&
      current(entry) &&
      !probing() &&
      !entry.frame.hasAttribute(VERIFYING)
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
    const pending = stream.joinPending(page, texts, rank, signal)
    if (!pending && !stable) return
    const request = { kind: 'waiting-answer', id, page } as const
    entry.state = request
    entry.subscription = { controller, candidate, issued: !!pending }
    const answer =
      pending ??
      stream.page(page, texts, rank, {
        normalized,
        visit: stream.visit(texts, false),
        signal,
        beforeSend: () => beforeSend(entry),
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
    if (
      state.kind !== 'queued' ||
      !current(entry) ||
      entry.frame.hasAttribute(VERIFYING) ||
      probing()
    )
      return
    if (cached === undefined && 'normalized' in state)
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
    if (entry.state.kind !== 'queued') return
    const cached = source.answered(entry.state.texts)
    if (stream || cached !== undefined) send(entry, cached, false)
  }

  const off = stream?.onPending?.((key) => {
    for (const entry of entries.values()) {
      const sub = entry.subscription
      if (sub && JSON.stringify(sub.candidate.texts) === key) sub.issued = true
      else if (entry.state.kind === 'queued') applyCached(entry)
    }
  })

  function refresh() {
    if (stopped) return
    const input = options.measure?.()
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

  function revisit(entry: Entry) {
    const { page, state } = entry
    if (readingRank(view, range, page) !== 'visible') return
    if (entry.subscription || state.kind === 'applying') returning.delete(page)
    const candidate =
      state.kind === 'failed'
        ? state.candidate
        : (entry.subscription?.candidate ?? state)
    if (candidate.kind !== 'queued') return
    if (returning.has(page) && source.answered(candidate.texts) === undefined) {
      entry.state = { kind: 'waiting-page' }
      return askPage(entry)
    }
    history.set(page, JSON.stringify(candidate.texts))
  }

  function trackReturns() {
    if (view && view !== lastView) {
      for (const page of history.keys()) {
        if (readingRank(view, range, page) !== 'visible') returning.delete(page)
        if (readingReturn(lastView, view, page)) returning.add(page)
      }
      lastView = view
    }
  }

  function reconcile(changed: boolean) {
    trackReturns()
    for (const entry of entries.values()) {
      const rank = readingRank(view, range, entry.page)
      if (!rank || (changed && !entry.subscription?.issued)) withdraw(entry)
      if (!rank) continue
      revisit(entry)
      applyCached(entry)
    }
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
    post(entry, { type: TEXT_REQUEST, id })
  }

  function receive(event: MessageEvent<unknown>) {
    const entry = Array.from(entries.values()).find(
      (item) => item.child === event.source,
    )
    if (
      !entry ||
      entry.origin !== event.origin ||
      !current(entry) ||
      entry.frame.hasAttribute(VERIFYING)
    )
      return
    const page = pageOfMessage(event.data)
    if (page !== null) return onPage(entry, page)
    const state = entry.state
    if (state.kind === 'applying' && saysTranslated(event.data, state)) {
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
      const key = JSON.stringify(texts)
      if (returning.delete(page) && history.get(page) === key)
        stream.visit(texts, true)
      if (readingRank(view, range, page) === 'visible') history.set(page, key)
      entry.state = { kind: 'queued', id, page, texts, normalized }
    } else {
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
