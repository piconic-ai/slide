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
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from './viewer-translation-events'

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
  if (!handle || !slug || !cover || !title) return null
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
    // After a failed request every title of the batch stays as it is.
  }
  return listTitleResponse(items, null)
}

/**
 * Replaces the titles that a list shows as text by their translations, once a reader
 * comes near. Until then they are there in the words of their authors (F50-AC292).
 */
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
      : ':is(.deck-card, .citation-row)[data-translation-handle][data-translation-slug]'
    const scope = viewerNotice ? '[data-reader-lists] ' + selector : selector
    for (const element of grid.querySelectorAll<HTMLElement>(scope)) {
      if (alreadyChecked(element)) continue
      known.add(element)
      const card = register(element)
      if (!card || (timeline && !listTitleText(card.item, target, caps))) {
        const cover = titleNode(element.querySelector('.deck-cover-name'))
        skipped.set(element, cover?.data)
        continue
      }
      cards.set(card.item, card)
      unsent.set(element, card)
      observer?.observe(element)
    }
    placeNotice()
  }

  function forget(card: Card) {
    known.delete(card.element)
    cards.delete(card.item)
    if (!cards.size) notice?.remove()
    unsent.delete(card.element)
    observer.unobserve(card.element)
  }

  function measure(card: Card, height: number) {
    const { top, bottom } = card.element.getBoundingClientRect()
    return { card, distance: Math.max(0, top - height, -bottom) }
  }

  function nearby() {
    if (!choiceAllowsTranslation(choice.read())) return []
    if (timeline && grid.hasAttribute('hidden')) return []
    const result = []
    const height = window.innerHeight
    const measured = Array.from(unsent.values())
      .filter(showsTitle)
      .map((card) => measure(card, height))
    for (const { card, distance } of measured) {
      if (distance > height) continue
      if (!matches(grid, card)) {
        forget(card)
        continue
      }
      const translated = saved?.get(JSON.stringify(card.item))
      if (typeof translated === 'string') {
        unsent.delete(card.element)
        observer.unobserve(card.element)
        apply(card.item, translated)
        continue
      }
      if (translated !== null) result.push({ item: card.item, distance })
    }
    return result
  }

  function apply(item: ListTitle, text: string) {
    saved?.set(JSON.stringify(item), text)
    const card = cards.get(item)
    if (!card || (timeline && grid.hasAttribute('hidden'))) return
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
    if (!active || pending !== undefined || !nearby().length) return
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
    // Requeue before aborting so a late completion cannot answer for the retry.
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
    observer?.disconnect()
    removals.disconnect()
    if (viewerNotice) grid.removeEventListener('scroll', check, true)
    window.removeEventListener('scroll', check)
    window.removeEventListener('resize', observe)
    clearTimeout(pending)
    pending = undefined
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
    for (const card of cards.values()) restoreLoadedCover(card)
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
