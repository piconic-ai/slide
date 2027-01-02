import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import {
  displayedTitle,
  singleTranslation,
  viewerTextRequest,
} from './viewer-text-translation'
import type { createTranslationSource } from './viewer-translation-source-client'

/** Has the header of the vertical view say what the title of the page says. */
export function watchReadingTitle(
  title: HTMLElement,
  setTitle: (text: string) => void,
) {
  const heading = title
    .closest('.viewer')
    ?.querySelector<HTMLElement>('.viewer-title h1')
  if (!heading) return
  const sync = () => setTitle(heading.textContent ?? '')
  sync()
  const observer = new MutationObserver(sync)
  observer.observe(heading, { childList: true })
  return () => observer.disconnect()
}

type TextOptions = {
  onUntranslated?: (target: 'title' | 'description') => void
  source: Pick<
    ReturnType<typeof createTranslationSource>,
    'answered' | 'get' | 'keep'
  >
  choice: ReturnType<typeof createTranslationChoice>
  caps: ReceiveCaps
  target: Lang
}

type TextAdapter = {
  read: () => string | null
  write: (answer: readonly string[] | null, put: (text: string) => void) => void
}

function titleText(element: HTMLElement, heading: string): TextAdapter {
  const original = { heading, tab: document.title }
  let tab = original.tab
  return {
    read: () => (document.title === tab ? element.textContent : null),
    write(answer, put) {
      const next = displayedTitle(original, answer)
      put(next.heading)
      document.title = next.tab
      // The browser collapses ASCII whitespace in document.title.
      tab = document.title
    },
  }
}

function descriptionText(element: HTMLElement, original: string): TextAdapter {
  return {
    read: () => element.textContent,
    write: (answer, put) => put(singleTranslation(answer) ?? original),
  }
}

export function watchViewerText(viewer: Element, options: TextOptions) {
  const stopTitle = watchText(
    viewer,
    options,
    'title',
    '.viewer-title h1',
    titleText,
  )
  const stopDescription = watchText(
    viewer,
    options,
    'description',
    '.viewer-description',
    descriptionText,
  )
  return () => {
    stopTitle?.()
    stopDescription?.()
  }
}

/**
 * Replaces a text by its translation once that is there. Until then, and where none
 * comes, it stays in the words of the author (F50-AC289).
 */
function watchText(
  viewer: Element,
  options: TextOptions,
  target: 'title' | 'description',
  selector: string,
  adapt: (element: HTMLElement, original: string) => TextAdapter,
) {
  const element = viewer.querySelector<HTMLElement>(
    `${selector}:is([data-translatable], [data-original])`,
  )
  let current = element?.textContent ?? ''
  // One that came translated has the words of the author beside it (F50-AC285).
  const original = element?.dataset.original ?? current
  const texts = viewerTextRequest(original, options.target, options.caps)
  if (!element || !texts) {
    options.onUntranslated?.(target)
    return
  }
  const { read, write } = adapt(element, original)
  const { choice, source } = options
  if (current !== original) source.keep(texts, [current])
  let generation = 0
  let automatic = choiceAllowsTranslation(choice.read())
  const matches = () =>
    viewer.isConnected && viewer.contains(element) && read() === current

  const clearHeight = () => {
    element.style.minHeight = ''
  }
  const put = (text: string) => {
    if (current === text) return
    current = text
    const height =
      current === original ? 0 : element.getBoundingClientRect().height
    if (height > 0) element.style.minHeight = `${height}px`
    else clearHeight()
    element.textContent = current
  }
  const show = (answer: readonly string[] | null) => {
    if (!matches()) return options.onUntranslated?.(target)
    write(answer, put)
    if (current !== original) choice.dispatch({ kind: 'shown' })
    else if (automatic) options.onUntranslated?.(target)
  }

  const update = () => {
    const request = ++generation
    if (!automatic || !matches()) return show(null)
    const known = source.answered(texts)
    if (known !== undefined) return show(known)
    void source.get(texts).then((answer) => {
      if (request === generation && automatic) show(answer)
    })
  }
  const unsubscribe = choice.subscribe((state) => {
    const next = choiceAllowsTranslation(state)
    if (next === automatic) return
    automatic = next
    update()
  })
  const view = document.defaultView
  view?.addEventListener('resize', clearHeight)
  view?.addEventListener('orientationchange', clearHeight)
  update()
  return () => {
    generation++
    unsubscribe()
    view?.removeEventListener('resize', clearHeight)
    view?.removeEventListener('orientationchange', clearHeight)
  }
}
