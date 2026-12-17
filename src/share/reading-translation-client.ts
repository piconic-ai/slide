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
  readingTranslationPages,
  readingTranslationView,
  type ReadingHold,
  type ReadingTranslation,
  type ReadingTranslationView,
} from './reading-translation'
import type { ReadingWindowInput } from './reading-window'
import {
  answersPending,
  pageOfMessage,
  sentencesToSend,
  saysTranslated,
  type Pending,
} from './viewer-translation'
import { HOLD_ATTRIBUTE, HOLD_STARTED } from './viewer-translation-hold'
import type { createTranslationSource } from './viewer-translation-source-client'

const VERIFYING = 'data-verifying'
const PROBING = 'data-probing'

type Options = {
  source: Pick<ReturnType<typeof createTranslationSource>, 'answered' | 'get'>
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

  function forget(entry: Entry) {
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

  function send(entry: Entry, cached?: readonly string[] | null) {
    const state = entry.state
    if (
      state.kind !== 'queued' ||
      !current(entry) ||
      entry.frame.hasAttribute(VERIFYING) ||
      probing()
    )
      return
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
    if (entry.state.kind !== 'queued' || probing()) return
    const cached = source.answered(entry.state.texts)
    if (cached !== undefined) send(entry, cached)
  }

  function flush() {
    if (stopped || !view || probing()) return
    const time = now()
    const remaining = READING_TRANSLATION_STABLE_MS - (time - view.since)
    if (remaining > 0) {
      if (timer === undefined)
        timer = schedule(() => {
          timer = undefined
          flush()
        }, remaining)
      return
    }
    const states = Array.from(entries.values(), (entry) => entry.state)
    for (const page of readingTranslationPages(view, range, states, time)) {
      const entry = entries.get(page)
      if (entry) send(entry)
    }
  }

  function update(input: ReadingWindowInput & { range: Range }) {
    if (stopped) return
    const next = readingTranslationView(input, view, now())
    if (next !== view && timer !== undefined) {
      cancel(timer)
      timer = undefined
    }
    view = next
    range = input.range
    flush()
  }

  function onPage(entry: Entry, page: number) {
    if (page !== entry.page) {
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
    if (state.kind !== 'waiting-text' || !answersPending(event.data, state))
      return
    const texts = sentencesToSend(event.data, state, options)
    entry.state = nextReadingTranslation(state, {
      kind: 'text',
      id: state.id,
      page: state.page,
      texts,
    })
    if (!texts) return release(entry)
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
