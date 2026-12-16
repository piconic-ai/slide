import {
  ORIGINAL_MESSAGE,
  TEXT_REQUEST,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import { parsePage } from '../share/path'
import { choiceAllowsTranslation } from '../share/translation-choice'
import type { createTranslationChoice } from '../share/translation-choice-client'
import type { createTranslationSource } from '../share/viewer-translation-source-client'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  framePending,
  nextFrameTranslation,
  type FrameEvent,
  type FrameState,
} from './article-frame-translation'

type Stop = () => void
type FrameOptions = {
  source: ReturnType<typeof createTranslationSource>
  choice: Pick<ReturnType<typeof createTranslationChoice>, 'read' | 'subscribe'>
  caps: ReceiveCaps
  target: Lang
}

type Entry = {
  box: HTMLElement
  frame: HTMLIFrameElement
  child: Window
  state: FrameState
  onLoad: Stop
  timer?: ReturnType<typeof setTimeout>
}

const WAIT_MS = 15_000
const FRAME = ':scope > iframe'

function versionOrigin(viewer: Element) {
  const deck = viewer.querySelector<HTMLIFrameElement>(
    'iframe#deck[data-share][src]:not([data-origin])',
  )
  if (!deck || !URL.canParse(deck.src)) return null
  const url = new URL(deck.src)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url.origin === viewer.ownerDocument.location.origin ? null : url.origin
}

export function watchArticleFrameTranslation(
  viewer: Element,
  { source, choice, caps, target }: FrameOptions,
): Stop {
  const entries = new Map<HTMLElement, Entry>()
  let serial = 0

  function current(entry: Entry, version = versionOrigin(viewer)) {
    const { box, frame, child, state } = entry
    const { origin, page } = state.key
    return (
      entries.get(box) === entry &&
      frame.isConnected &&
      viewer.contains(box) &&
      box.querySelector(FRAME) === frame &&
      frame.contentWindow === child &&
      frame.src === `${origin}/#${page}` &&
      box.dataset.articleFrame === origin &&
      box.dataset.articleFramePage === String(page) &&
      version === origin
    )
  }

  function apply(entry: Entry, state: FrameState) {
    const previous = entry.state.kind
    clearTimeout(entry.timer)
    entry.state = state
    if (framePending(state)) {
      entry.timer = setTimeout(() => {
        advance(entry, { kind: 'timeout', pending: state })
      }, WAIT_MS)
    }
    const { id, origin } = state.key
    const post = (message: unknown) => entry.child.postMessage(message, origin)
    switch (state.kind) {
      case 'waiting-page':
        return post({ type: 'slide:page-request' })
      case 'waiting-text':
        return post({ type: TEXT_REQUEST, id })
      case 'asking': {
        const answer = (texts: readonly string[] | null) =>
          advance(entry, { kind: 'answer', request: state, texts })
        const cached = source.answered(state.originals)
        if (cached !== undefined) answer(cached)
        else void source.get(state.originals).then(answer, () => answer(null))
        return
      }
      case 'waiting-ack':
        return post({ type: TRANSLATION_MESSAGE, id, texts: state.texts })
      case 'original':
        return post({ type: ORIGINAL_MESSAGE })
      case 'failed':
        // The child may have written the translation before the ack arrived.
        if (previous === 'waiting-ack' || previous === 'translated')
          post({ type: ORIGINAL_MESSAGE })
    }
  }

  function advance(entry: Entry, event: FrameEvent) {
    if (!current(entry)) return
    const next = nextFrameTranslation(entry.state, event)
    if (next !== entry.state) apply(entry, next)
  }

  function register(box: HTMLElement, origin: string) {
    const frame = box.querySelector<HTMLIFrameElement>(FRAME)
    const child = frame?.contentWindow
    const page = parsePage(box.dataset.articleFramePage ?? '')
    if (!frame || !child || page === null) return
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
      child,
      state,
      onLoad: () => advance(entry, { kind: 'load', id: crypto.randomUUID() }),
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
    clearTimeout(entry.timer)
    entry.frame.removeEventListener('load', entry.onLoad)
    entries.delete(entry.box)
  }

  function sync() {
    const origin = versionOrigin(viewer)
    for (const entry of entries.values()) {
      if (!current(entry, origin)) forget(entry)
    }
    if (!origin) return
    const boxes = viewer.querySelectorAll<HTMLElement>(
      'div[data-article-frame]',
    )
    for (const box of boxes) {
      if (!entries.has(box)) register(box, origin)
    }
  }

  function receive(event: MessageEvent<unknown>) {
    for (const entry of entries.values()) {
      if (
        entry.child === event.source &&
        entry.state.key.origin === event.origin
      )
        return advance(entry, { kind: 'message', data: event.data, caps })
    }
  }

  const unsubscribe = choice.subscribe((value) => {
    const automatic = choiceAllowsTranslation(value)
    for (const entry of entries.values()) {
      advance(entry, { kind: 'choice', automatic, id: crypto.randomUUID() })
    }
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
