import {
  ORIGINAL_MESSAGE,
  TEXT_REQUEST,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import { parsePage } from '../share/path'
import { choiceAllowsTranslation } from '../share/translation-choice'
import type { createTranslationChoice } from '../share/translation-choice-client'
import {
  frameNotice,
  type NoticeState,
} from '../share/viewer-translation-notice'
import type { createTranslationSource } from '../share/viewer-translation-source-client'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  ARTICLE_FRAME_WAIT_MS,
  framePending,
  nextFrameTranslation,
  type FrameEvent,
  type FrameState,
} from './article-frame-translation'
import { publicDeckOrigin } from './article-frames-client'
import { proximity } from './article-frame-window'

type Stop = () => void
type FrameOptions = {
  source: Pick<ReturnType<typeof createTranslationSource>, 'answered' | 'get'>
  stream?: Pick<ReturnType<typeof createTranslationSource>, 'page' | 'visit'>
  choice: Pick<ReturnType<typeof createTranslationChoice>, 'read' | 'subscribe'>
  caps: ReceiveCaps
  target: Lang
  onNotice?: (state: NoticeState) => void
}

type Entry = {
  box: HTMLElement
  frame: HTMLIFrameElement
  ready: WeakSet<Window>
  state: FrameState
  onLoad: Stop
  timer?: ReturnType<typeof setTimeout>
  subscription?: AbortController
}

const FRAME = ':scope > iframe'

function loadedWindow(frame: HTMLIFrameElement): WeakSet<Window> {
  const child = frame.contentWindow
  if (child) {
    try {
      // The initial about:blank is readable. The public deck is cross-origin.
      void child.location.href
    } catch {
      return new WeakSet([child])
    }
  }
  return new WeakSet()
}

function readyChild(entry: Entry) {
  const child = entry.frame.contentWindow
  return child && entry.ready.has(child) ? child : null
}

function post(entry: Entry, message: unknown) {
  const child = readyChild(entry)
  if (!child) return
  try {
    child.postMessage(message, entry.state.key.origin)
  } catch {
    // Navigation may have started since the check. Resume on the next load.
    entry.ready.delete(child)
    clearTimeout(entry.timer)
  }
}

export function watchArticleFrameTranslation(
  viewer: Element,
  { source, stream, choice, caps, target, onNotice }: FrameOptions,
): Stop {
  const entries = new Map<HTMLElement, Entry>()
  const notices = new Map<HTMLElement, NoticeState>()
  let lastNotice: NoticeState | undefined
  let serial = 0

  function boxNotice([box, state]: [HTMLElement, NoticeState]): NoticeState {
    // A cached translation can return, but only a mounted frame can show it.
    if (state === 'shown' && !entries.has(box)) return 'reserved'
    return state
  }

  function reportNotice() {
    const next = choiceAllowsTranslation(choice.read())
      ? frameNotice(Array.from(notices, boxNotice))
      : 'hidden'
    if (next === lastNotice) return
    lastNotice = next
    onNotice?.(next)
  }

  const versionOrigin = () => publicDeckOrigin(viewer, viewer.ownerDocument)

  function current(entry: Entry, version = versionOrigin()) {
    const { box, frame, state } = entry
    const { origin, page } = state.key
    return (
      entries.get(box) === entry &&
      frame.isConnected &&
      viewer.contains(box) &&
      box.querySelector(FRAME) === frame &&
      frame.contentWindow !== null &&
      frame.src === `${origin}/#${page}` &&
      box.dataset.articleFrame === origin &&
      box.dataset.articleFramePage === String(page) &&
      version === origin
    )
  }

  function cancel(entry: Entry) {
    clearTimeout(entry.timer)
    entry.subscription?.abort()
    entry.subscription = undefined
  }

  function arm(entry: Entry, pending: FrameState) {
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
      advance(entry, { kind: 'timeout', pending })
    }, ARTICLE_FRAME_WAIT_MS)
  }

  function ask(entry: Entry, request: Extract<FrameState, { kind: 'asking' }>) {
    const { originals, normalized, key } = request
    const child = readyChild(entry)
    const live = () =>
      entry.state === request &&
      readyChild(entry) === child &&
      current(entry) &&
      choiceAllowsTranslation(choice.read())
    const answer = (texts: readonly string[] | null) => {
      if (!live()) return
      if (stream && texts === null && source.answered(originals) === null)
        return advance(entry, { kind: 'excluded', request })
      advance(entry, { kind: 'answer', request, texts })
    }
    const cached = source.answered(originals)
    if (cached !== undefined) return answer(cached)
    if (!stream)
      return void source.get(originals).then(answer, () => answer(null))
    const rect = entry.box.getBoundingClientRect()
    const position = proximity(rect, window.innerHeight)
    const rank = position?.visible ? 'visible' : 'near'
    entry.subscription = new AbortController()
    const result = stream.page(key.page, originals, rank, {
      normalized,
      visit: stream.visit(originals, false),
      signal: entry.subscription.signal,
      beforeSend: live,
      article: { onLegacy: () => arm(entry, request) },
    })
    void result.then(answer, () => answer(null))
  }

  function apply(entry: Entry, state: FrameState) {
    const previous = entry.state.kind
    cancel(entry)
    entry.state = state
    const pending = framePending(state)
    if (pending || state.kind === 'original') notices.set(entry.box, 'reserved')
    else if (state.kind === 'translated') notices.set(entry.box, 'shown')
    else notices.set(entry.box, 'hidden')
    // A frame can stay on about:blank indefinitely without firing load.
    if (pending && !(stream && state.kind === 'asking')) arm(entry, state)
    if (!readyChild(entry)) return
    const { id } = state.key
    switch (state.kind) {
      case 'waiting-page':
        return post(entry, { type: 'slide:page-request' })
      case 'waiting-text':
        return post(entry, {
          type: TEXT_REQUEST,
          id,
          ...(stream && { originalFirst: true }),
        })
      case 'asking':
        return ask(entry, state)
      case 'waiting-ack':
        return post(entry, {
          type: TRANSLATION_MESSAGE,
          id,
          texts: state.texts,
        })
      case 'original':
        return post(entry, { type: ORIGINAL_MESSAGE })
      case 'failed':
        if (state.reason === 'rejected') return
        // The child may have written the translation before the ack arrived.
        if (previous === 'waiting-ack' || previous === 'translated')
          post(entry, { type: ORIGINAL_MESSAGE })
    }
  }

  function advance(entry: Entry, event: FrameEvent) {
    if (!current(entry)) return
    const next = nextFrameTranslation(entry.state, event)
    if (next === entry.state) return
    apply(entry, next)
    if (event.kind !== 'choice') reportNotice()
  }

  function register(box: HTMLElement, origin: string) {
    const frame = box.querySelector<HTMLIFrameElement>(FRAME)
    if (!frame) {
      if (box.dataset.articleFrameFailed !== undefined)
        notices.set(box, 'hidden')
      return
    }
    const page = parsePage(box.dataset.articleFramePage ?? '')
    if (page === null) return
    const state: FrameState = {
      kind: choiceAllowsTranslation(choice.read())
        ? 'waiting-page'
        : 'original',
      key: {
        frame: ++serial,
        origin,
        page,
        target,
        document: 0,
        selection: 0,
        id: crypto.randomUUID(),
      },
    }
    const entry: Entry = {
      box,
      frame,
      ready: loadedWindow(frame),
      state,
      onLoad: () => {
        entry.ready = loadedWindow(frame)
        advance(entry, { kind: 'load', id: crypto.randomUUID() })
      },
    }
    entries.set(box, entry)
    if (!current(entry, origin)) {
      entries.delete(box)
      return
    }
    frame.addEventListener('load', entry.onLoad)
    // The other component may have mounted and loaded the frame already.
    apply(entry, state)
  }

  function forget(entry: Entry) {
    cancel(entry)
    entry.frame.removeEventListener('load', entry.onLoad)
    entries.delete(entry.box)
  }

  function sync() {
    const origin = versionOrigin()
    for (const entry of entries.values()) {
      if (!current(entry, origin)) forget(entry)
    }
    const boxes = viewer.querySelectorAll<HTMLElement>(
      'div[data-article-frame]',
    )
    const removed = new Set(notices.keys())
    for (const box of boxes) {
      if (!origin || box.dataset.articleFrame !== origin) continue
      removed.delete(box)
      // A distant box may not have an iframe yet.
      if (!notices.has(box)) notices.set(box, 'reserved')
      if (!entries.has(box)) register(box, origin)
    }
    for (const box of removed) notices.delete(box)
    reportNotice()
  }

  function receive(event: MessageEvent<unknown>) {
    for (const entry of entries.values()) {
      const child = readyChild(entry)
      if (
        child &&
        child === event.source &&
        entry.state.key.origin === event.origin
      )
        return advance(entry, {
          kind: 'message',
          data: event.data,
          caps,
          marked: !!stream,
        })
    }
  }

  const unsubscribe = choice.subscribe((value) => {
    const automatic = choiceAllowsTranslation(value)
    for (const entry of entries.values()) {
      advance(entry, { kind: 'choice', automatic, id: crypto.randomUUID() })
    }
    reportNotice()
  })
  const observer = new MutationObserver(sync)
  observer.observe(viewer, {
    childList: true,
    subtree: true,
    attributeFilter: [
      'src',
      'data-origin',
      'data-article-frame',
      'data-article-frame-page',
    ],
  })
  window.addEventListener('message', receive)
  sync()
  return () => {
    observer.disconnect()
    unsubscribe()
    window.removeEventListener('message', receive)
    for (const entry of entries.values()) forget(entry)
  }
}
