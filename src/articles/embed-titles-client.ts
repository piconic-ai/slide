import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  type ListTitle,
  listTitleBatches,
} from '../share/list-title-translation'
import { askForWords } from '../share/own-words-client'
import { requestTitles } from '../share/list-title-translation-client'
import { choiceAllowsTranslation } from '../share/translation-choice'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_STATE_EVENT,
  TRANSLATED_AROUND_EVENT,
} from '../share/viewer-translation-events'

/** On a page of other slides whose title the browser may ask for (src/articles/markdown.ts). */
const DECK = ['data-translation-handle', 'data-translation-slug'] as const
const ASKED = `.article-embed[${DECK.join('][')}]`

const TIMEOUT_MS = 15_000

const titleOf = (embed: Element) => embed.querySelector('.article-embed-title')

/**
 * A label with a title in quotes, with another in its place. In Japanese the name of the
 * author stands before the title, and in English after it: either may hold it, too.
 */
function relabelled(label: string, title: string, text: string, lang: Lang) {
  const at =
    lang === 'ja'
      ? label.lastIndexOf(`『${title}』`)
      : label.indexOf(`“${title}”`)
  return at < 0
    ? label
    : label.slice(0, at + 1) + text + label.slice(at + 1 + title.length)
}

/**
 * Writes a title in the language of the reader just as the service writes one that is
 * kept: with the words that each place has itself along. The elements are new ones, so
 * that what turns a page to its own words finds them, should the reader want these by now.
 */
function translate(embed: Element, title: string, text: string, lang: Lang) {
  for (const name of DECK) embed.removeAttribute(name)
  const link = embed.querySelector('.article-embed-link')
  const label = link?.getAttribute('aria-label')
  if (label) {
    link!.setAttribute('data-own-label', label)
    link!.setAttribute('aria-label', relabelled(label, title, text, lang))
  }
  for (const element of [
    embed.querySelector('.deck-cover-name'),
    titleOf(embed),
  ]) {
    const own = element?.textContent
    if (!own?.startsWith(title)) continue
    const written = element!.cloneNode(false) as Element
    written.setAttribute('data-own-words', own)
    written.textContent = text + own.slice(title.length)
    element!.replaceWith(written)
  }
}

type Deck = Readonly<{ item: ListTitle; embeds: Element[] }>

/** The slides whose title is to be asked for, each with all pages of theirs in the article. */
function decksOf(page: Element) {
  const decks = new Map<string, Deck>()
  for (const embed of page.querySelectorAll(ASKED)) {
    const [handle = '', slug = ''] = DECK.map(
      (name) => embed.getAttribute(name) ?? '',
    )
    const known = decks.get(`${handle}/${slug}`)
    const title = titleOf(embed)?.textContent ?? ''
    if (known) known.embeds.push(embed)
    else
      decks.set(`${handle}/${slug}`, {
        item: { handle, slug, title },
        embeds: [embed],
      })
  }
  return [...decks.values()]
}

/**
 * Replaces the titles of other slides under the pages of theirs that an article shows, as
 * a reader comes near the first of these. Until then they are there in the words of their
 * authors, and stay so while the reader wants the page in these (F50-AC320).
 */
export function watchEmbedTitles(
  page: Element,
  { target, caps }: Readonly<{ target: Lang; caps: ReceiveCaps }>,
) {
  const listeners = new AbortController()
  const { signal } = listeners
  /** The slides whose title is still to be asked for. */
  const waiting = new Set(decksOf(page))
  let requests = new AbortController()
  let near: IntersectionObserver | undefined
  let isOriginal = false

  function watch(deck: Deck) {
    waiting.add(deck)
    for (const embed of deck.embeds) near?.observe(embed)
  }

  async function ask(decks: readonly Deck[]) {
    const { signal } = requests
    const limit = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
    for (const deck of decks) waiting.delete(deck)
    const items = decks.map(({ item }) => item)
    const texts = await requestTitles(items, target, limit)
    if (signal.aborted) {
      // These are due again, and at once where they are wanted again by now.
      for (const deck of decks) watch(deck)
      return
    }
    for (const [i, { item, embeds }] of decks.entries()) {
      if (texts[i] === item.title) continue
      for (const embed of embeds)
        translate(embed, item.title, texts[i]!, target)
      // The mark of the translation is the way back.
      page.dispatchEvent(new Event(TRANSLATED_AROUND_EVENT, { bubbles: true }))
    }
  }

  function start() {
    if (near || isOriginal) return
    requests = new AbortController()
    const watching = new IntersectionObserver(
      (entries) => {
        // What was seen before the reader wanted the original may be told after that.
        if (near !== watching) return
        const seen = new Set(
          entries.filter((entry) => entry.isIntersecting).map((e) => e.target),
        )
        const due = [...waiting].filter(({ embeds }) =>
          embeds.some((embed) => seen.has(embed)),
        )
        for (const embed of due.flatMap(({ embeds }) => embeds))
          watching.unobserve(embed)
        const inOrder = due.map(({ item }, distance) => ({ item, distance }))
        for (const items of listTitleBatches(inOrder, target, caps))
          void ask(due.filter(({ item }) => items.includes(item)))
      },
      { rootMargin: '100% 0px' },
    )
    near = watching
    for (const deck of waiting) watch(deck)
  }
  function stop() {
    near?.disconnect()
    near = undefined
    requests.abort()
  }

  page.addEventListener(
    READING_TRANSLATION_STATE_EVENT,
    (event) => {
      const state =
        event instanceof CustomEvent &&
        parseTranslationStateDetail(event.detail)
      if (!state) return
      isOriginal = !choiceAllowsTranslation(state.choice)
      if (isOriginal) stop()
      else start()
    },
    // It is told on one part of the page, and does not bubble.
    { capture: true, signal },
  )
  // A page that is kept for the way back goes on where it was.
  window.addEventListener('pagehide', stop, { signal })
  window.addEventListener('pageshow', start, { signal })
  // Not one is asked for where the reader wants the original already.
  askForWords(page)
  start()
  return () => {
    listeners.abort()
    stop()
  }
}
