import { widthDigits } from '../site/poster-shape'
import { askForWords } from './own-words-client'
import { choiceAllowsTranslation } from './translation-choice'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
} from './viewer-translation-events'

const isText = (node: ChildNode): node is ChildNode & CharacterData =>
  node.nodeType === Node.TEXT_NODE

/** Sets a large name as wide as this many ems, and returns what it was set as. */
function setWidth(name: Element, digits: ReturnType<typeof widthDigits>) {
  const names = Object.keys(digits) as (keyof typeof digits)[]
  const before = names.map((one) => [one, name.getAttribute(one)] as const)
  for (const one of names) {
    const digit = digits[one]
    if (digit === undefined) name.removeAttribute(one)
    else name.setAttribute(one, String(digit))
  }
  return before
}

/** The same for a label with a name in it, which is only heard, or seen when pointed at. */
function labelOwn(element: HTMLElement, own: string) {
  for (const label of ['aria-label', 'alt', 'title']) {
    const shown = element.getAttribute(label)
    if (shown === null) continue
    element.setAttribute(label, own)
    return () => element.setAttribute(label, shown)
  }
  return null
}

/** Gives a name the words that it has on its own page, and returns what turns it back. */
function turnToOwn(element: HTMLElement) {
  const { ownWords: own, ownLabel } = element.dataset
  if (ownLabel !== undefined) return labelOwn(element, ownLabel)
  const text = Array.from(element.childNodes).find(isText)
  if (!text || own === undefined) return null
  const shown = text.data
  text.data = own
  const large = element.closest<HTMLElement>('[data-own-width]')
  const before =
    large && setWidth(large, widthDigits(Number(large.dataset.ownWidth)))
  return () => {
    text.data = shown
    for (const [name, digit] of before ?? [])
      if (digit === null) large!.removeAttribute(name)
      else large!.setAttribute(name, digit)
  }
}

/**
 * Turns the names and texts that a page came with in the language of its reader to its
 * own words, and back, whenever the page is told so (F50-AC303). A large one takes the
 * size that goes with its words.
 */
export function watchOwnNames(page: Element) {
  const back = new Map<Element, () => void>()
  let added: MutationObserver | undefined
  function turn() {
    for (const element of page.querySelectorAll<HTMLElement>(
      '[data-own-words], [data-own-label]',
    )) {
      const bring = back.has(element) ? null : turnToOwn(element)
      if (bring) back.set(element, bring)
    }
  }
  function own() {
    if (added) return
    turn()
    added = new MutationObserver(turn)
    added.observe(page, { subtree: true, childList: true })
  }
  function translated() {
    added?.disconnect()
    added = undefined
    for (const bring of back.values()) bring()
    back.clear()
  }
  const listeners = new AbortController()
  page.addEventListener(
    READING_TRANSLATION_STATE_EVENT,
    (event) => {
      const state =
        event instanceof CustomEvent &&
        parseTranslationStateDetail(event.detail)
      if (!state) return
      if (choiceAllowsTranslation(state.choice)) translated()
      else own()
    },
    // It is told on one part of a page, and does not bubble.
    { capture: true, signal: listeners.signal },
  )
  askForWords(page)
  return () => {
    listeners.abort()
    added?.disconnect()
  }
}
