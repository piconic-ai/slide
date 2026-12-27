import type { Lang } from '../site/i18n'
import {
  translatedImagePath,
  imageAction,
  imageDistance,
  nextImages,
} from './translated-image'
import { OPEN_PANEL } from './list-title-translation'
import { TRANSLATION_ORIGINAL_EVENT } from './viewer-translation-events'

const COVER =
  '.timeline-card-body a.card-cover.compact-slide .deck-cover > img[data-cover]'

type Delay = { attempt: number; deadline: number }
type Retry =
  | (Delay & { kind: 'paused' })
  | (Delay & { kind: 'scheduled'; timer: ReturnType<typeof setTimeout> })
  | { kind: 'ready'; attempt: number }
  | { kind: 'running'; transfer: AbortController; attempt: number }
  | { kind: 'stopped' }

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
  transfer: AbortController
} & (
  | { phase: 'fetch' | 'waiting' }
  | { phase: 'decode'; layer: HTMLImageElement }
)
type Candidate = { distance: number; url: string } & (
  | { kind: 'fetch'; slot: Slot }
  | { kind: 'decode'; slot: Slot & Pending }
)
type Original = Extract<ReturnType<typeof imageAction>, { kind: 'original' }>
type State = Slot &
  (Pending | { kind: 'ready'; layer: HTMLImageElement } | Original)

/**
 * The path of the image on the screen: of the widths of one, the chosen one.
 * A window made wider later keeps the image it has in the other language, since
 * a cover changes once and no more (F50-AC252). A picture of the author's own
 * has no path: it is not the slide's first page.
 */
function shownPath(image: HTMLImageElement) {
  if (image.getAttribute('data-own') !== null) return ''
  return image.srcset && image.currentSrc
    ? new URL(image.currentSrc).pathname
    : (image.getAttribute('src') ?? '')
}

function loaded(image: HTMLImageElement) {
  return image.complete && image.naturalWidth > 0 && !image.hidden
}

/**
 * Whether a cover has not come to rest: its slide comes forward with it first
 * (src/site/cover-wait.css). Nobody says so where that script is not there.
 */
const isComing = ({ parentElement: holder }: HTMLImageElement) =>
  holder?.dataset.holdName !== undefined &&
  holder.dataset.loaded === undefined &&
  document.documentElement.dataset.covers !== undefined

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
  const retries = new Map<string, Retry>()
  const listeners = new AbortController()
  const { signal } = listeners
  let sequence = 0
  let active = 0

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
      if (state.phase === 'decode') state.layer.removeAttribute('src')
      for (const other of states.values())
        if (other.kind === 'pending' && other.transfer === state.transfer)
          return
      abortTransfer(state.url, state.transfer)
    }
    if (state.kind === 'ready') state.layer.remove()
  }

  function abortTransfer(url: string, transfer: AbortController) {
    const retry = retries.get(url)
    if (retry?.kind === 'running' && retry.transfer === transfer) {
      // The delay already elapsed, but the aborted request spent one attempt.
      retries.set(
        url,
        current() && retry.attempt < 3
          ? { kind: 'ready', attempt: retry.attempt }
          : { kind: 'stopped' },
      )
    }
    transfer.abort()
  }

  function refresh(records: MutationRecord[]) {
    if (records.some((record) => record.attributeName === 'lang'))
      syncRetries([])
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

  function schedule(url: string, { attempt, deadline }: Delay) {
    const remaining = Math.max(0, Math.ceil(deadline - performance.now()))
    const timer = setTimeout(() => {
      if (retries.get(url) !== scheduled) return
      retries.set(url, { kind: 'paused', attempt, deadline })
      scan()
    }, remaining)
    const scheduled: Retry = { kind: 'scheduled', timer, attempt, deadline }
    retries.set(url, scheduled)
  }

  function syncRetries(candidates: Candidate[]) {
    const nearby = new Set(candidates.map((item) => item.url))
    for (const [url, retry] of retries) {
      if (retry.kind === 'scheduled' && !nearby.has(url)) {
        clearTimeout(retry.timer)
        const { deadline, attempt } = retry
        retries.set(url, { kind: 'paused', deadline, attempt })
      } else if (retry.kind === 'paused' && nearby.has(url)) {
        if (retry.deadline > performance.now()) schedule(url, retry)
        else retries.set(url, { kind: 'ready', attempt: retry.attempt })
      }
    }
  }

  function check() {
    const panel = current() && root.querySelector(OPEN_PANEL)
    if (!panel) return syncRetries([])
    const candidates: Candidate[] = []
    for (const original of panel.querySelectorAll<HTMLImageElement>(COVER)) {
      const candidate = inspect(panel, original)
      if (candidate) candidates.push(candidate)
    }
    syncRetries(candidates)
    const eligible = candidates.filter(({ url }) => {
      const retry = retries.get(url)
      return !retry || retry.kind === 'ready'
    })
    for (const item of nextImages(eligible, active)) {
      active++
      if (item.kind === 'decode') void decode(item.slot)
      else start(item.url, candidates)
    }
  }

  function start(url: string, candidates: Candidate[]) {
    const transfer = new AbortController()
    for (const other of candidates)
      if (other.kind === 'fetch' && other.url === url)
        subscribe(other.slot, transfer, 'fetch')
    const retry = retries.get(url)
    const attempt = retry?.kind === 'ready' ? retry.attempt + 1 : 0
    if (attempt) retries.set(url, { kind: 'running', transfer, attempt })
    void download(url, transfer, attempt)
  }

  function inspect(
    panel: Element,
    original: HTMLImageElement,
  ): Candidate | undefined {
    const parent = original.parentElement
    if (!parent || !loaded(original) || original.closest('[hidden]')) return
    const state = states.get(original)
    if (state && !(state.kind === 'pending' && state.phase === 'waiting'))
      return
    const { top, bottom } = original.getBoundingClientRect()
    const gap = imageDistance(top, bottom, window.innerHeight)
    if (gap === null) return
    if (state)
      return { kind: 'decode', slot: state, url: state.url, distance: gap }
    const src = original.getAttribute('src') ?? ''
    const url = translatedImagePath(shownPath(original), language)
    if (!url) return
    return join({ panel, parent, original, src, url }, gap)
  }

  function join(slot: Slot, gap: number): Candidate | undefined {
    const { url } = slot
    for (const other of states.values()) {
      if (other.kind !== 'pending' || other.url !== url) continue
      const phase = other.phase === 'fetch' ? 'fetch' : 'waiting'
      const joined = subscribe(slot, other.transfer, phase)
      if (phase === 'waiting')
        return { kind: 'decode', slot: joined, url, distance: gap }
      return
    }
    return { kind: 'fetch', slot, url, distance: gap }
  }

  function subscribe(
    slot: Slot,
    transfer: AbortController,
    phase: 'fetch' | 'waiting',
  ) {
    const id = ++sequence
    const pending: Slot & Pending = {
      ...slot,
      kind: 'pending',
      id,
      transfer,
      phase,
    }
    states.set(slot.original, pending)
    return pending
  }

  function release() {
    active--
    queueMicrotask(scan)
  }

  async function download(
    url: string,
    transfer: AbortController,
    attempt: number,
  ) {
    try {
      const response = await send(url, {
        mode: 'same-origin',
        signal: transfer.signal,
      })
      const action = imageAction(
        response.status,
        response.headers.get('Retry-After'),
        attempt,
      )
      if (action.kind === 'decode') await response.arrayBuffer()
      else await response.body?.cancel()
      finish(transfer, action, attempt)
    } catch {
      finish(transfer, { kind: 'original', reason: 'failed' }, attempt)
    } finally {
      release()
    }
  }

  // Publish the shared result to all subscribers before filling the free slot.
  function finish(
    transfer: AbortController,
    action: ReturnType<typeof imageAction>,
    attempt: number,
  ) {
    let url: string | undefined
    for (const state of states.values()) {
      if (
        state.kind !== 'pending' ||
        state.transfer !== transfer ||
        !live(state)
      )
        continue
      url = state.url
      if (action.kind === 'retry') states.delete(state.original)
      else if (action.kind === 'original')
        states.set(state.original, { ...state, ...action })
      else state.phase = 'waiting'
    }
    if (!url) return
    if (action.kind === 'retry')
      schedule(url, { attempt, deadline: performance.now() + action.delayMs })
    else if (action.kind === 'decode') retries.delete(url)
    else if (attempt) retries.set(url, { kind: 'stopped' })
  }

  async function decode(slot: Slot & Pending) {
    try {
      const layer = new Image()
      states.set(slot.original, { ...slot, phase: 'decode', layer })
      layer.alt = ''
      layer.referrerPolicy = 'no-referrer'
      if (!live(slot)) return
      layer.src = slot.url
      await layer.decode()
      if (!live(slot)) return
      const cover = () => {
        if (!live(slot)) return
        const { original } = slot
        if (isComing(original)) return void requestAnimationFrame(cover)
        ;(original as ChildNode).after(layer)
        states.set(original, { ...slot, kind: 'ready', layer })
      }
      // Give even a cached original a chance to paint before covering it.
      requestAnimationFrame(() => requestAnimationFrame(cover))
    } catch {
      if (live(slot))
        states.set(slot.original, {
          ...slot,
          kind: 'original',
          reason: 'failed',
        })
    } finally {
      release()
    }
  }

  function original() {
    listeners.abort()
    observer.disconnect()
    syncRetries([])
    retries.clear()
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
