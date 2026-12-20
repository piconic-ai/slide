import { routeOf } from '@/zero/shared'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  type ListTitle,
  listTitleBatches,
  listTitleResponse,
  listTitleText,
  OPEN_PANEL,
} from './list-title-translation'
import { READING_TRANSLATION_HOLD_MS } from './reading-translation'
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from './viewer-translation-events'
import { HOLD_ANIMATION, HOLD_ATTRIBUTE } from './viewer-translation-hold'

type Options = {
  mode?: 'list' | 'timeline' | { kind: 'viewer'; notice: Element }
  choice: ReturnType<typeof createTranslationChoice>
  onShown: (shown: boolean) => void
  target: Lang
  caps: ReceiveCaps
}

type Card = {
  element: HTMLElement
  item: ListTitle
  title:
    | { kind: 'regular'; name: CharacterData }
    | { kind: 'compact'; link: Element }
  citationCover: Element | null
  cover: CharacterData
  current: string
  translated?: string
  hold:
    | 'distant'
    | 'released'
    | { timer: ReturnType<typeof setTimeout>; deadline: number }
}

function isTextNode(node: ChildNode): node is ChildNode & CharacterData {
  return node.nodeType === Node.TEXT_NODE
}

function titleNode(parent: Element | null): CharacterData | null {
  if (!parent) return null
  for (const node of parent.childNodes) {
    if (isTextNode(node)) return node
  }
  return null
}

function cardTitle(
  element: HTMLElement,
  cover: CharacterData,
): Card['title'] | null {
  const regular =
    element.querySelector('.deck-name') ??
    element.querySelector('.citation-title')
  if (regular) {
    const name = titleNode(regular)
    return name?.data === cover.data ? { kind: 'regular', name } : null
  }
  const link = element.querySelector('a.card-cover.compact-slide')
  return link?.getAttribute('aria-label') === cover.data
    ? { kind: 'compact', link }
    : null
}

function register(element: HTMLElement): Card | null {
  const { translationHandle: handle, translationSlug: slug } = element.dataset
  const cover = titleNode(element.querySelector('.deck-cover-name'))
  const title = cover && cardTitle(element, cover)
  if (!handle || !slug || !cover || !title) {
    element.removeAttribute(HOLD_ATTRIBUTE)
    return null
  }
  const link = element.querySelector('.deck-name')
    ? null
    : element.querySelector('a.citation-cover')
  return {
    element,
    citationCover:
      link?.getAttribute('aria-label') === cover.data ? link : null,
    item: { handle, slug, title: cover.data },
    title,
    cover,
    current: cover.data,
    hold: 'distant',
  }
}

function matches(grid: Element, card: Card) {
  const { element, item, title, cover, current } = card
  const found = cardTitle(element, cover)
  return (
    grid.isConnected &&
    grid.contains(element) &&
    element.dataset.translationHandle === item.handle &&
    element.dataset.translationSlug === item.slug &&
    (title.kind === 'regular'
      ? found?.kind === 'regular' && found.name === title.name
      : found?.kind === 'compact' && found.link === title.link) &&
    titleNode(element.querySelector('.deck-cover-name')) === cover &&
    cover.data === current
  )
}

function write(card: Card, text: string) {
  if (card.title.kind === 'regular') card.title.name.data = text
  else card.title.link.setAttribute('aria-label', text)
  if (card.citationCover?.getAttribute('aria-label') === card.current)
    card.citationCover.setAttribute('aria-label', text)
  card.cover.data = text
  card.current = text
}

function showsTitle(card: Card) {
  if (card.title.kind === 'regular') return true
  const image = card.element.querySelector<HTMLImageElement>(
    '.deck-cover > img[data-cover]',
  )
  return !image || image.hidden
}

function release(card: Card) {
  if (typeof card.hold === 'object') clearTimeout(card.hold.timer)
  card.hold = 'released'
  card.element.removeAttribute(HOLD_ATTRIBUTE)
}

function remainingHold(card: Card) {
  let remaining = READING_TRANSLATION_HOLD_MS
  if (card.element.hasAttribute(HOLD_ATTRIBUTE)) {
    // The server's hold may have started well before hydration.
    const node = card.title.kind === 'regular' ? card.title.name : card.cover
    const animation = node.parentElement
      ?.getAnimations()
      .find(
        (effect) =>
          'animationName' in effect && effect.animationName === HOLD_ANIMATION,
      )
    if (animation?.playState === 'finished') return 0
    if (typeof animation?.currentTime === 'number')
      remaining -= animation.currentTime
  }
  return remaining
}

function holdUntil(card: Card, deadline: number) {
  const remaining = deadline - Date.now()
  if (remaining <= 0) return release(card)
  if (!card.element.hasAttribute(HOLD_ATTRIBUTE))
    card.element.setAttribute(HOLD_ATTRIBUTE, '')
  card.hold = { deadline, timer: setTimeout(() => release(card), remaining) }
}

async function requestTitles(
  items: ListTitle[],
  target: Lang,
  signal: AbortSignal,
) {
  try {
    const response = await fetch(
      routeOf('POST /api/public/translations/titles'),
      {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, items }),
      },
    )
    if (response.ok) return listTitleResponse(items, await response.json())
  } catch {
    // A failed request releases the entire batch.
  }
  return listTitleResponse(items, null)
}

export function watchListTitleTranslation(grid: Element, options: Options) {
  const { choice, target, caps, mode = 'list' } = options
  const timeline = mode === 'timeline'
  const viewerNotice = typeof mode === 'object' ? mode.notice : null
  let notice: Element | null = null
  // A null entry joins a pending request across panel changes.
  const saved = timeline ? new Map<string, string | null>() : undefined
  const known = new WeakSet<HTMLElement>()
  const skipped = new WeakMap<HTMLElement, string | undefined>()
  const cards = new Map<ListTitle, Card>()
  const unsent = new Map<Element, Card>()
  const inFlight = new Map<ListTitle[], AbortSignal>()
  let observer: IntersectionObserver
  let pending: ReturnType<typeof setTimeout> | undefined
  let active = false
  let requests = new AbortController()

  function alreadyChecked(element: HTMLElement) {
    if (!known.has(element)) return false
    if (!skipped.has(element)) return true
    const cover = titleNode(element.querySelector('.deck-cover-name'))
    if (skipped.get(element) === cover?.data) return true
    skipped.delete(element)
    return false
  }

  function placeNotice() {
    if (!viewerNotice) return
    const first = grid.querySelector<HTMLElement>(
      '[data-reader-lists] .deck-grid',
    )
    if (!first || !cards.size) {
      notice?.remove()
      return
    }
    const row = first.previousElementSibling
    if (notice && row === notice) return
    if (row?.hasAttribute('data-viewer-translation')) {
      notice = row
      notice.replaceChildren(viewerNotice)
    } else {
      notice = document.createElement('div')
      notice.setAttribute('data-viewer-translation', '')
      notice.appendChild(viewerNotice)
      first.parentElement?.insertBefore(notice, first)
    }
    notice.setAttribute('role', 'status')
    notice.setAttribute('aria-live', 'polite')
  }

  function collect() {
    const selector = timeline
      ? '.timeline-card-body[data-translation-handle][data-translation-slug]'
      : `:is(.deck-card, .citation-row)[${HOLD_ATTRIBUTE}]`
    const scope = viewerNotice ? '[data-reader-lists] ' + selector : selector
    for (const element of grid.querySelectorAll<HTMLElement>(scope)) {
      if (alreadyChecked(element)) continue
      known.add(element)
      const card = register(element)
      if (!card || (timeline && !listTitleText(card.item, target, caps))) {
        const cover = titleNode(element.querySelector('.deck-cover-name'))
        skipped.set(element, cover?.data)
        if (card) release(card)
        continue
      }
      // Start the translation hold only when the fallback text is exposed.
      if (!choiceAllowsTranslation(choice.read())) release(card)
      else if (!showsTitle(card)) element.removeAttribute(HOLD_ATTRIBUTE)
      cards.set(card.item, card)
      unsent.set(element, card)
      observer?.observe(element)
    }
    placeNotice()
  }

  // A layout change may expose a distant original before the proximity callback.
  function seen(entries: IntersectionObserverEntry[]) {
    if (!active) return
    for (const entry of entries) {
      const card = unsent.get(entry.target)
      if (entry.isIntersecting && card?.hold === 'distant') release(card)
    }
  }
  const visibility = new IntersectionObserver(seen, { rootMargin: '0px' })

  function forget(card: Card) {
    release(card)
    known.delete(card.element)
    cards.delete(card.item)
    if (!cards.size) notice?.remove()
    unsent.delete(card.element)
    visibility.unobserve(card.element)
    observer.unobserve(card.element)
  }

  function measure(card: Card, height: number) {
    const { top, bottom } = card.element.getBoundingClientRect()
    const distance = Math.max(0, top - height, -bottom)
    const deadline =
      distance <= height && card.hold === 'distant'
        ? Date.now() + remainingHold(card)
        : undefined
    return { card, distance, deadline }
  }

  function releaseDistant(card: Card) {
    if (card.hold !== 'distant' || !card.element.hasAttribute(HOLD_ATTRIBUTE))
      return
    card.element.removeAttribute(HOLD_ATTRIBUTE)
    visibility.observe(card.element)
  }

  function nearby() {
    if (!choiceAllowsTranslation(choice.read())) return []
    if (timeline && grid.hasAttribute('hidden')) return []
    const result = []
    const height = window.innerHeight
    const measured = Array.from(unsent.values())
      .filter(showsTitle)
      .map((card) => measure(card, height))
    seen(visibility.takeRecords())
    for (const { card, distance, deadline } of measured) {
      if (distance > height) {
        releaseDistant(card)
        continue
      }
      if (!matches(grid, card)) {
        forget(card)
        continue
      }
      visibility.unobserve(card.element)
      const translated = saved?.get(JSON.stringify(card.item))
      if (typeof translated === 'string') {
        unsent.delete(card.element)
        observer.unobserve(card.element)
        apply(card.item, translated)
        continue
      }
      if (deadline !== undefined && card.hold === 'distant')
        holdUntil(card, deadline)
      if (translated !== null) result.push({ item: card.item, distance })
    }
    return result
  }

  function apply(item: ListTitle, text: string) {
    saved?.set(JSON.stringify(item), text)
    const card = cards.get(item)
    if (!card || (timeline && grid.hasAttribute('hidden'))) return
    release(card)
    if (text === item.title || !showsTitle(card) || !matches(grid, card)) return
    write(card, text)
    if (viewerNotice) {
      card.translated = text
      options.onShown(true)
      return
    }
    if (
      choice.read().kind === 'auto-seen' &&
      (timeline || card.title.kind === 'compact')
    )
      options.onShown(true)
    else choice.dispatch({ kind: 'shown' })
  }

  function send() {
    pending = undefined
    if (!active) return
    // Remeasure after coalescing scroll and intersection notifications.
    for (const items of listTitleBatches(nearby(), target, caps)) {
      for (const item of items) {
        saved?.set(JSON.stringify(item), null)
        const card = cards.get(item)!
        unsent.delete(card.element)
        observer.unobserve(card.element)
      }
      const signal = AbortSignal.any([
        requests.signal,
        AbortSignal.timeout(15_000),
      ])
      inFlight.set(items, signal)
      void requestTitles(items, target, signal).then((answers) => {
        if (!inFlight.delete(items)) return
        items.forEach((item, i) =>
          apply(item, signal.aborted ? item.title : answers[i]),
        )
        if (saved) check()
      })
    }
  }

  function check() {
    // Hold newly exposed titles before paint even when a batch is queued.
    if (!active || !nearby().length || pending !== undefined) return
    pending = setTimeout(send, 0)
  }

  function observe() {
    if (!active) return
    observer?.disconnect()
    observer = new IntersectionObserver(check, {
      rootMargin: `${window.innerHeight}px 0px`,
    })
    for (const element of unsent.keys()) observer.observe(element)
    check()
  }

  function pagehide() {
    pause()
    interruptRequests()
  }

  function interruptRequests() {
    // Requeue before aborting so a late completion cannot release the retry's hold.
    for (const [items, signal] of inFlight) {
      if (signal.aborted) continue
      inFlight.delete(items)
      for (const item of items) {
        saved?.delete(JSON.stringify(item))
        const card = cards.get(item)
        if (card) unsent.set(card.element, card)
      }
    }
    requests.abort()
  }

  function pause() {
    active = false
    visibility.disconnect()
    observer?.disconnect()
    removals.disconnect()
    if (viewerNotice) grid.removeEventListener('scroll', check, true)
    window.removeEventListener('scroll', check)
    window.removeEventListener('resize', observe)
    clearTimeout(pending)
    pending = undefined
    for (const card of cards.values())
      if (typeof card.hold === 'object') clearTimeout(card.hold.timer)
  }

  function stop() {
    pagehide()
    unsubscribe()
    notice?.remove()
    if (viewerNotice)
      grid.removeEventListener(READING_TRANSLATION_STATE_EVENT, sync)
    window.removeEventListener('pagehide', pagehide)
    window.removeEventListener('pageshow', restore)
    clearCards(choice.read().kind === 'original')
    saved?.clear()
  }

  function clearCards(original: boolean) {
    if (original) options.onShown(false)
    for (const card of cards.values()) {
      known.delete(card.element)
      release(card)
      if (original && card.current !== card.item.title && matches(grid, card))
        write(card, card.item.title)
    }
    unsent.clear()
    cards.clear()
  }

  function switchPanel() {
    const parent = grid.parentElement
    const next = parent?.querySelector(OPEN_PANEL)
    pause()
    clearCards(true)
    if (!next) {
      if (parent)
        removals.observe(parent, {
          childList: true,
          attributeFilter: ['hidden'],
          subtree: true,
        })
      return
    }
    grid = next
    resume()
  }

  function refreshCards(changed: boolean, children: boolean) {
    for (const card of cards.values()) {
      if (
        !grid.contains(card.element) ||
        (timeline && children && !matches(grid, card))
      )
        forget(card)
      else if (changed) restoreLoadedCover(card)
    }
    if ((timeline || viewerNotice) && children) {
      collect()
      updateNotice()
    }
  }

  const removals = new MutationObserver((records) => {
    if (!active) {
      if (!requests.signal.aborted && timeline) switchPanel()
      return
    }
    if (!grid.isConnected) return stop()
    if (timeline && grid.hasAttribute('hidden')) return switchPanel()
    const changed = records.some(isCoverChange)
    const children = records.some(
      (record) =>
        record.type === 'childList' || record.type === 'characterData',
    )
    if (!changed && !children) return
    refreshCards(changed, children)
    if (!changed && mode === 'list') return
    check()
  })

  function restoreLoadedCover(card: Card) {
    if (card.current === card.item.title || showsTitle(card)) return
    if (!matches(grid, card)) return
    write(card, card.item.title)
    updateNotice()
  }

  function updateNotice() {
    const shown = [...cards.values()].some(
      (other) => other.current !== other.item.title,
    )
    if (viewerNotice || !shown) options.onShown(shown)
  }

  function isCoverChange(record: MutationRecord) {
    return (
      record.type === 'attributes' &&
      (record.target as Element).matches('.deck-cover > img[data-cover]')
    )
  }

  function observeChanges() {
    if (viewerNotice) {
      for (const slot of grid.querySelectorAll('[data-reader-lists]'))
        removals.observe(slot, { childList: true })
    } else {
      removals.observe(timeline ? grid : (grid.parentElement ?? grid), {
        childList: true,
        characterData: timeline,
        attributeFilter: ['hidden'],
        subtree: true,
      })
    }
  }

  function resume() {
    if (!grid.isConnected) return stop()
    if (timeline && grid.hasAttribute('hidden')) return switchPanel()
    active = true
    if (viewerNotice) refreshCards(false, true)
    else if (timeline) collect()
    for (const card of cards.values()) {
      restoreLoadedCover(card)
      if (typeof card.hold === 'object') holdUntil(card, card.hold.deadline)
      else if (
        card.hold === 'distant' &&
        showsTitle(card) &&
        !card.element.hasAttribute(HOLD_ATTRIBUTE)
      )
        visibility.observe(card.element)
    }
    observeChanges()
    // Capture non-bubbling side-column scrolls before visibility is reported.
    if (viewerNotice) grid.addEventListener('scroll', check, true)
    window.addEventListener('scroll', check)
    window.addEventListener('resize', observe)
    observe()
  }

  function restore(event: PageTransitionEvent) {
    if (!event.persisted || !requests.signal.aborted) return
    requests = new AbortController()
    resume()
  }

  function sync(event: Event) {
    if (event.target !== grid || !(event instanceof CustomEvent)) return
    const state = parseTranslationStateDetail(event.detail)
    if (state)
      choice.dispatch({
        kind: choiceAllowsTranslation(state.choice) ? 'auto' : 'original',
      })
  }

  function switchViewer(auto: boolean) {
    if (!auto) {
      clearTimeout(pending)
      pending = undefined
      interruptRequests()
      inFlight.clear()
      requests = new AbortController()
    }
    for (const card of cards.values()) {
      if (!auto) release(card)
      if (card.translated && matches(grid, card))
        write(card, auto ? card.translated : card.item.title)
    }
    updateNotice()
    if (auto) observe()
  }

  if (viewerNotice) {
    grid.addEventListener(READING_TRANSLATION_STATE_EVENT, sync)
    grid.dispatchEvent(new Event(READING_TRANSLATION_SYNC_EVENT))
  }
  const unsubscribe = choice.subscribe((state) => {
    if (viewerNotice) switchViewer(choiceAllowsTranslation(state))
    else if (!choiceAllowsTranslation(state)) {
      if (timeline && grid.parentElement instanceof EventTarget)
        grid.parentElement.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
      stop()
    } else options.onShown(state.kind === 'auto-seen')
  })
  window.addEventListener('pagehide', pagehide)
  window.addEventListener('pageshow', restore)
  if (mode === 'list') collect()
  if (viewerNotice || choiceAllowsTranslation(choice.read())) resume()
  else stop()
  return stop
}
