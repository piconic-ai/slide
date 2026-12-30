import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { READING_TRANSLATION_HOLD_MS } from './reading-translation'
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import {
  displayedTitle,
  singleTranslation,
  viewerTextRequest,
} from './viewer-text-translation'
import { HOLD_ANIMATION, HOLD_ATTRIBUTE } from './viewer-translation-hold'
import type { createTranslationSource } from './viewer-translation-source-client'

export function watchReadingTitle(
  title: HTMLElement,
  setTitle: (text: string) => void,
) {
  const heading = title
    .closest('.viewer')
    ?.querySelector<HTMLElement>('.viewer-title h1')
  if (!heading) return

  // The heading's CSS deadline can precede hydration or the JS timer.
  const reveal = () => {
    title.style.visibility = ''
  }
  const sync = () => {
    setTitle(heading.textContent ?? '')
    if (!heading.hasAttribute(HOLD_ATTRIBUTE)) reveal()
  }
  const onEnd = (event: AnimationEvent) => {
    if (event.animationName === HOLD_ANIMATION) reveal()
  }
  if (heading.hasAttribute(HOLD_ATTRIBUTE)) {
    const expired = heading
      .getAnimations()
      .some(
        (animation) =>
          'animationName' in animation &&
          animation.animationName === HOLD_ANIMATION &&
          animation.playState === 'finished',
      )
    if (!expired) title.style.visibility = 'hidden'
    heading.addEventListener('animationend', onEnd)
  }
  sync()
  const observer = new MutationObserver(sync)
  observer.observe(heading, {
    childList: true,
    attributeFilter: [HOLD_ATTRIBUTE],
  })
  return () => {
    observer.disconnect()
    heading.removeEventListener('animationend', onEnd)
  }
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

function watchText(
  viewer: Element,
  options: TextOptions,
  target: 'title' | 'description',
  selector: string,
  adapt: (element: HTMLElement, original: string) => TextAdapter,
) {
  const find = (mark: string) =>
    viewer.querySelector<HTMLElement>(`${selector}[${mark}]`)
  // Hidden until its translation comes, or translated in the page as it came (F50-AC285).
  const held = find(HOLD_ATTRIBUTE)
  const element = held ?? find('data-original')
  if (!element) {
    options.onUntranslated?.(target)
    return
  }
  let current = element.textContent ?? ''
  const savedOriginal = held ? undefined : element.dataset.original
  const original = savedOriginal ?? current
  const { read, write } = adapt(element, original)
  const texts = viewerTextRequest(original, options.target, options.caps)
  const { choice, source } = options
  let timer: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    if (savedOriginal !== undefined) return
    clearTimeout(timer)
    element.removeAttribute(HOLD_ATTRIBUTE)
  }
  if (!texts) {
    release()
    options.onUntranslated?.(target)
    return
  }

  if (savedOriginal !== undefined) source.keep(texts, [current])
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
    release()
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
  // Only the server sets the hold. Resuming translation must not restart it.
  if (savedOriginal === undefined)
    timer = setTimeout(release, READING_TRANSLATION_HOLD_MS)
  update()
  return () => {
    generation++
    unsubscribe()
    view?.removeEventListener('resize', clearHeight)
    view?.removeEventListener('orientationchange', clearHeight)
    release()
  }
}
