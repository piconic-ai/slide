import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  type ListTitle,
  listTitleBatches,
  listTitleResponse,
} from './list-title-translation'
import { READING_TRANSLATION_HOLD_MS } from './reading-translation'
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import { HOLD_ANIMATION, HOLD_ATTRIBUTE } from './viewer-translation-hold'

type Options = {
  choice: ReturnType<typeof createTranslationChoice>
  onShown: (shown: boolean) => void
  target: Lang
  caps: ReceiveCaps
}

type Card = {
  element: HTMLElement
  item: ListTitle
  name: CharacterData
  cover: CharacterData
  current: string
  hold: 'distant' | 'released' | ReturnType<typeof setTimeout>
}

function isTextNode(node: ChildNode): node is ChildNode & CharacterData {
  return node.nodeType === Node.TEXT_NODE
}

function titleNode(
  element: HTMLElement,
  selector: string,
): CharacterData | null {
  const parent = element.querySelector(selector)
  if (!parent) return null
  for (const node of parent.childNodes) {
    if (isTextNode(node)) return node
  }
  return null
}

function register(element: HTMLElement): Card | null {
  const { translationHandle: handle, translationSlug: slug } = element.dataset
  const name = titleNode(element, '.deck-name')
  const cover = titleNode(element, '.deck-cover-name')
  if (!handle || !slug || !name || !cover || name.data !== cover.data) {
    element.removeAttribute(HOLD_ATTRIBUTE)
    return null
  }
  return {
    element,
    item: { handle, slug, title: name.data },
    name,
    cover,
    current: name.data,
    hold: 'distant',
  }
}

function matches(grid: Element, card: Card) {
  const { element, item, name, cover, current } = card
  return (
    grid.isConnected &&
    grid.contains(element) &&
    element.dataset.translationHandle === item.handle &&
    element.dataset.translationSlug === item.slug &&
    titleNode(element, '.deck-name') === name &&
    titleNode(element, '.deck-cover-name') === cover &&
    name.data === current &&
    cover.data === current
  )
}

function write(card: Card, text: string) {
  card.name.data = text
  card.cover.data = text
  card.current = text
}

function release(card: Card) {
  if (card.hold !== 'distant' && card.hold !== 'released')
    clearTimeout(card.hold)
  card.hold = 'released'
  card.element.removeAttribute(HOLD_ATTRIBUTE)
}

function approach(card: Card) {
  if (card.hold !== 'distant') return
  let remaining = READING_TRANSLATION_HOLD_MS
  if (card.element.hasAttribute(HOLD_ATTRIBUTE)) {
    // The server's hold may have started well before hydration.
    const animation = card.name.parentElement
      ?.getAnimations()
      .find(
        (effect) =>
          'animationName' in effect && effect.animationName === HOLD_ANIMATION,
      )
    if (animation?.playState === 'finished') return release(card)
    if (typeof animation?.currentTime === 'number')
      remaining -= animation.currentTime
  } else {
    card.element.setAttribute(HOLD_ATTRIBUTE, '')
  }
  if (remaining <= 0) return release(card)
  card.hold = setTimeout(() => release(card), remaining)
}

async function requestTitles(items: ListTitle[], target: Lang) {
  try {
    const response = await fetch('/api/public/translations/titles', {
      method: 'POST',
      mode: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target, items }),
    })
    if (response.ok) return listTitleResponse(items, await response.json())
  } catch {
    // A failed request releases the entire batch.
  }
  return listTitleResponse(items, null)
}

export function watchListTitleTranslation(grid: Element, options: Options) {
  const { choice, target, caps } = options
  const cards = new Map<ListTitle, Card>()
  const unsent = new Map<Element, Card>()
  for (const element of grid.querySelectorAll<HTMLElement>(
    `.deck-card[${HOLD_ATTRIBUTE}]`,
  )) {
    const card = register(element)
    if (!card) continue
    cards.set(card.item, card)
    unsent.set(element, card)
  }
  let observer: IntersectionObserver
  let pending: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  // A layout change may expose a distant original before the proximity callback.
  function seen(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      const card = unsent.get(entry.target)
      if (entry.isIntersecting && card?.hold === 'distant') release(card)
    }
  }
  const visibility = new IntersectionObserver(seen, { rootMargin: '0px' })

  function forget(card: Card) {
    release(card)
    cards.delete(card.item)
    unsent.delete(card.element)
    visibility.unobserve(card.element)
    observer.unobserve(card.element)
  }

  function nearby() {
    const height = window.innerHeight
    const result = []
    seen(visibility.takeRecords())
    for (const card of unsent.values()) {
      const { top, bottom } = card.element.getBoundingClientRect()
      const distance = Math.max(0, top - height, -bottom)
      if (distance > height) {
        if (
          card.hold === 'distant' &&
          card.element.hasAttribute(HOLD_ATTRIBUTE)
        ) {
          card.element.removeAttribute(HOLD_ATTRIBUTE)
          visibility.observe(card.element)
        }
        continue
      }
      if (!matches(grid, card)) {
        forget(card)
        continue
      }
      visibility.unobserve(card.element)
      approach(card)
      result.push({ item: card.item, distance })
    }
    return result
  }

  function apply(item: ListTitle, text: string) {
    const card = cards.get(item)
    if (!card) return
    release(card)
    if (text === item.title || !matches(grid, card)) return
    write(card, text)
    choice.dispatch({ kind: 'shown' })
  }

  function send() {
    pending = undefined
    if (stopped) return
    // Remeasure after coalescing scroll and intersection notifications.
    for (const items of listTitleBatches(nearby(), target, caps)) {
      for (const item of items) {
        const card = cards.get(item)!
        unsent.delete(card.element)
        observer.unobserve(card.element)
      }
      void requestTitles(items, target).then((answers) => {
        items.forEach((item, i) => apply(item, answers[i]))
      })
    }
  }

  function check() {
    if (stopped || !nearby().length || pending !== undefined) return
    pending = setTimeout(send, 0)
  }

  function observe() {
    if (stopped) return
    observer?.disconnect()
    observer = new IntersectionObserver(check, {
      rootMargin: `${window.innerHeight}px 0px`,
    })
    for (const element of unsent.keys()) observer.observe(element)
    check()
  }

  function stop() {
    if (stopped) return
    stopped = true
    unsubscribe()
    options.onShown(false)
    visibility.disconnect()
    observer?.disconnect()
    removals.disconnect()
    window.removeEventListener('scroll', check)
    window.removeEventListener('resize', observe)
    window.removeEventListener('pagehide', stop)
    clearTimeout(pending)
    for (const card of cards.values()) {
      release(card)
      if (card.current !== card.item.title && matches(grid, card))
        write(card, card.item.title)
    }
    unsent.clear()
    cards.clear()
  }

  const removals = new MutationObserver(() => {
    if (!grid.isConnected) return stop()
    for (const card of cards.values())
      if (!grid.contains(card.element)) forget(card)
  })
  removals.observe(document, { childList: true, subtree: true })
  const unsubscribe = choice.subscribe((state) => {
    if (!choiceAllowsTranslation(state)) stop()
    else options.onShown(state.kind === 'auto-seen')
  })
  window.addEventListener('scroll', check)
  window.addEventListener('resize', observe)
  window.addEventListener('pagehide', stop)
  if (choiceAllowsTranslation(choice.read())) observe()
  else stop()
  return stop
}
