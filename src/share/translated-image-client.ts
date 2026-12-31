import type { Lang } from '../site/i18n'
import { hasKanaOrKanji } from '../translations/source-language'
import { askForWords, nameOwnWords } from './own-words-client'
import {
  translatedImagePath,
  imageAction,
  imageDistance,
  nextImages,
} from './translated-image'
import { choiceAllowsTranslation } from './translation-choice'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
  TRANSLATED_AROUND_EVENT,
  TRANSLATED_PAGE_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from './viewer-translation-events'

/**
 * The covers of slides in any list, and the pages of other slides in an article that
 * may be translated: a draft is not, nor what its author keeps as it is (F50-AC296).
 */
export const COVER =
  ':is(.slide-face, .deck-cover) > img[data-cover]:not(.viewer-article:not([data-translates-pages]) *)'

type Delay = { attempt: number; deadline: number }
type Retry =
  | (Delay & { kind: 'paused' })
  | (Delay & { kind: 'scheduled'; timer: ReturnType<typeof setTimeout> })
  | { kind: 'ready'; attempt: number }
  | { kind: 'running'; transfer: AbortController; attempt: number }
  | { kind: 'stopped' }

type Slot = {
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

const besides = new WeakMap<HTMLImageElement, string>()

/**
 * The title of the slides that a cover is of. Some covers leave it to the name beside
 * them, which a translation is written into later: it is read as it first was.
 */
function titleOf(image: HTMLImageElement) {
  if (image.alt) return image.alt
  const title =
    besides.get(image) ?? image.previousElementSibling?.textContent ?? ''
  besides.set(image, title)
  return title
}

/**
 * Whether a cover may be in another language than the reader's. Slides with Japanese in
 * their title are taken to have it on their cover, so a reader of it needs no other: to
 * find that out of the cover itself takes the service a browser and some seconds. A
 * title without says nothing, as many a talk in Japanese has one (F50-AC240).
 */
const mayDiffer = (image: HTMLImageElement, language: Lang) =>
  language !== 'ja' || !hasKanaOrKanji(titleOf(image))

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

/**
 * Has the covers of a page in the reader's language, until the reader chooses the
 * original on any part of it, and again after the translation is chosen (F50-AC303).
 */
export function watchTranslatedImages(
  root: Element,
  language: Lang,
  send: typeof fetch = fetch,
) {
  const listeners = new AbortController()
  // Both are told on one part of the page, and do not bubble.
  const told = { capture: true, signal: listeners.signal }
  let stop: (() => void) | undefined
  let originals: MutationObserver | undefined
  /** What brings back the covers that the page came with (F50-AC300), by their image. */
  const back = new Map<HTMLImageElement, () => void>()
  function restore() {
    for (const image of root.querySelectorAll<HTMLImageElement>(COVER)) {
      const bring = nameOwnWords(image)
      if (bring) back.set(image, bring)
    }
  }
  const original = () => {
    stop?.()
    stop = undefined
    if (originals) return
    restore()
    originals = new MutationObserver(restore)
    originals.observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ['src', 'srcset'],
    })
  }
  root.addEventListener(TRANSLATION_ORIGINAL_EVENT, original, told)
  root.addEventListener(
    READING_TRANSLATION_STATE_EVENT,
    (event) => {
      const state =
        event instanceof CustomEvent &&
        parseTranslationStateDetail(event.detail)
      if (!state) return
      if (!choiceAllowsTranslation(state.choice)) original()
      else {
        originals?.disconnect()
        originals = undefined
        for (const bring of back.values()) bring()
        back.clear()
        stop ??= layTranslatedImages(root, language, send)
      }
    },
    told,
  )
  // Not one is asked for where the reader wants the original already.
  askForWords(root)
  if (!originals) stop ??= layTranslatedImages(root, language, send)
  return () => {
    listeners.abort()
    originals?.disconnect()
    stop?.()
  }
}

/**
 * Lays the cover in the reader's language over each cover in a part of the page, once
 * it is there. It is asked for as a reader comes near, a few at a time (F50-AC255).
 */
function layTranslatedImages(
  root: Element,
  language: Lang,
  send: typeof fetch,
) {
  const states = new Map<HTMLImageElement, State>()
  const retries = new Map<string, Retry>()
  const listeners = new AbortController()
  const { signal } = listeners
  let sequence = 0
  let active = 0
  let isLeft = false
  /** How often the page was left: what was under way then may never end. */
  let leaves = 0

  function current() {
    return (
      !signal.aborted &&
      root.isConnected &&
      document.documentElement.lang === language
    )
  }

  function sameSlot({ original, parent, src }: Slot) {
    return (
      current() &&
      root.contains(original) &&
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
    if (sameSlot(slot) && !slot.original.closest('[hidden]')) return true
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
    if (!current() || isLeft) return syncRetries([])
    const candidates: Candidate[] = []
    for (const original of root.querySelectorAll<HTMLImageElement>(COVER)) {
      const candidate = inspect(original)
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

  function inspect(original: HTMLImageElement): Candidate | undefined {
    // Before all else, for a title that is read as it first was.
    if (!mayDiffer(original, language)) return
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
    return join({ parent, original, src, url }, gap)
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

  function release(since: number) {
    if (since === leaves) active--
    queueMicrotask(scan)
  }

  async function download(
    url: string,
    transfer: AbortController,
    attempt: number,
  ) {
    const since = leaves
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
      release(since)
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
    const since = leaves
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
        // On the page of a slide, the mark of the translation is the way back to it.
        const article = original.closest('.viewer-article')
        const kind = article ? TRANSLATED_PAGE_EVENT : TRANSLATED_AROUND_EVENT
        ;(article ?? original.closest('.viewer'))?.dispatchEvent(
          new Event(kind, { bubbles: true }),
        )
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
      release(since)
    }
  }

  const observer = new MutationObserver(refresh)
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributeFilter: ['hidden', 'src'],
  })
  // A removal of the whole part is invisible from inside it.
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
  // A browser breaks off what is under way when a page is left. It is asked for again
  // when the reader comes back to the page as it was, where nothing is loaded anew.
  window.addEventListener(
    'pagehide',
    () => {
      isLeft = true
      leaves++
      active = 0
      for (const state of states.values())
        if (state.kind === 'pending') discard(state)
    },
    { signal },
  )
  window.addEventListener(
    'pageshow',
    () => {
      isLeft = false
      scan()
    },
    { signal },
  )
  check()
  return () => {
    listeners.abort()
    observer.disconnect()
    syncRetries([])
    retries.clear()
    for (const state of states.values()) discard(state)
  }
}
