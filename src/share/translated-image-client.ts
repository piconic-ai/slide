import type { Lang } from '../site/i18n'
import {
  translatedImagePath,
  imageAction,
  imageDistance,
} from './translated-image'
import { OPEN_PANEL } from './list-title-translation'
import { TRANSLATION_ORIGINAL_EVENT } from './viewer-translation-events'

const COVER =
  '.timeline-card-body a.card-cover.compact-slide .deck-cover > img[data-cover]'

type Slot = {
  panel: Element
  parent: Element
  original: HTMLImageElement
  src: string
  url: string
}
type Pending = {
  kind: 'pending'
  id: number
  transfer: {
    controller: AbortController
    action: Promise<ReturnType<typeof imageAction>>
  }
  phase: 'fetch' | 'waiting' | 'decode'
}
type Original = Extract<ReturnType<typeof imageAction>, { kind: 'original' }>
type State = Slot &
  (Pending | { kind: 'ready'; layer: HTMLImageElement } | Original)

function loaded(image: HTMLImageElement) {
  return image.complete && image.naturalWidth > 0 && !image.hidden
}

function nearby(image: HTMLImageElement) {
  const { top, bottom } = image.getBoundingClientRect()
  return imageDistance(top, bottom, window.innerHeight) !== null
}

function changed(state: State, record: MutationRecord) {
  const { original } = state
  if (record.type === 'childList')
    return Array.from(record.removedNodes).some((node) =>
      node.contains(original),
    )
  if (record.attributeName === 'src') return record.target === original
  if (record.attributeName === 'lang') return true
  return state.kind === 'pending' && record.target.contains(original)
}

export function watchTranslatedImages(
  root: Element,
  enabled: boolean,
  language: Lang,
  send: typeof fetch = fetch,
) {
  if (!enabled) return
  const states = new Map<HTMLImageElement, State>()
  const listeners = new AbortController()
  const { signal } = listeners
  let sequence = 0

  function current() {
    return (
      !signal.aborted &&
      root.isConnected &&
      document.documentElement.lang === language
    )
  }

  function sameSlot({ original, panel, parent, src }: Slot) {
    return (
      current() &&
      panel.parentElement === root &&
      panel.contains(original) &&
      original.parentElement === parent &&
      original.matches(COVER) &&
      original.getAttribute('src') === src &&
      loaded(original)
    )
  }

  function discard(state: State) {
    states.delete(state.original)
    if (state.kind === 'pending') {
      for (const other of states.values())
        if (other.kind === 'pending' && other.transfer === state.transfer)
          return
      state.transfer.controller.abort()
    }
    if (state.kind === 'ready') state.layer.remove()
  }

  function refresh(records: MutationRecord[]) {
    for (const state of states.values()) {
      if (!sameSlot(state) || records.some((r) => changed(state, r)))
        discard(state)
    }
    check()
  }

  function live(slot: Slot & Pending) {
    // A promise can settle before the observer reports a round trip.
    const records = observer.takeRecords()
    if (records.length) refresh(records)
    const state = states.get(slot.original)
    if (state?.kind !== 'pending' || state.id !== slot.id) return false
    if (
      sameSlot(slot) &&
      root.querySelector(OPEN_PANEL) === slot.panel &&
      !slot.original.closest('[hidden]')
    )
      return true
    // An unobserved change can otherwise leave this request pending forever.
    discard(state)
    return false
  }

  function check() {
    if (!current()) return
    const panel = root.querySelector(OPEN_PANEL)
    if (!panel) return
    for (const original of panel.querySelectorAll<HTMLImageElement>(COVER)) {
      inspect(panel, original)
    }
  }

  function inspect(panel: Element, original: HTMLImageElement) {
    const parent = original.parentElement
    if (!parent || !loaded(original) || original.closest('[hidden]')) return
    const state = states.get(original)
    if (state) {
      if (state.kind === 'pending' && state.phase === 'waiting')
        void decode(state)
      return
    }
    const src = original.getAttribute('src') ?? ''
    const url = translatedImagePath(src, language)
    if (!url || !nearby(original)) return
    const slot: Slot & Pending = {
      panel,
      parent,
      original,
      src,
      url,
      kind: 'pending',
      id: ++sequence,
      transfer: transferFor(url),
      phase: 'fetch',
    }
    states.set(original, slot)
    void request(slot)
  }

  // Share the response body, but keep each card's decode and lifetime separate.
  function transferFor(url: string): Pending['transfer'] {
    for (const state of states.values())
      if (state.kind === 'pending' && state.url === url) return state.transfer
    const controller = new AbortController()
    return { controller, action: download(url, controller.signal) }
  }

  async function download(url: string, signal: AbortSignal) {
    const response = await send(url, { mode: 'same-origin', signal })
    const action = imageAction(response.status)
    if (action.kind === 'decode') await response.arrayBuffer()
    return action
  }

  function fail(slot: Slot & Pending) {
    if (live(slot))
      states.set(slot.original, { ...slot, kind: 'original', reason: 'failed' })
  }

  async function request(slot: Slot & Pending) {
    try {
      const action = await slot.transfer.action
      if (!live(slot)) return
      if (action.kind === 'original') {
        states.set(slot.original, { ...slot, ...action })
        return
      }
      await decode(slot)
    } catch {
      fail(slot)
    }
  }

  async function decode(slot: Slot & Pending) {
    if (!nearby(slot.original)) {
      // Resume the second GET on return without repeating the first.
      slot.phase = 'waiting'
      return
    }
    slot.phase = 'decode'
    try {
      const layer = new Image()
      layer.alt = ''
      layer.referrerPolicy = 'no-referrer'
      if (!live(slot)) return
      layer.src = slot.url
      await layer.decode()
      if (!live(slot)) return
      // Give even a cached original a chance to paint before covering it.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!live(slot)) return
          const { original } = slot
          ;(original as ChildNode).after(layer)
          states.set(original, { ...slot, kind: 'ready', layer })
        })
      })
    } catch {
      fail(slot)
    }
  }

  function original() {
    listeners.abort()
    observer.disconnect()
    for (const state of states.values()) discard(state)
  }

  const observer = new MutationObserver(refresh)
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributeFilter: ['hidden', 'src'],
  })
  // A removal of the whole tab set is invisible from inside the root.
  const html = document.documentElement
  for (
    let node = root.parentElement;
    node && node !== html;
    node = node.parentElement
  )
    observer.observe(node, { childList: true })
  observer.observe(html, { childList: true, attributeFilter: ['lang'] })
  const scan = () => refresh(observer.takeRecords())
  root.addEventListener('load', scan, { capture: true, signal })
  window.addEventListener('scroll', scan, { capture: true, signal })
  window.addEventListener('resize', scan, { signal })
  root.addEventListener(TRANSLATION_ORIGINAL_EVENT, original, { signal })
  check()
  return original
}
