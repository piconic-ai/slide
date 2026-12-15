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
  source: ReturnType<typeof createTranslationSource>
  choice: ReturnType<typeof createTranslationChoice>
  caps: ReceiveCaps
  target: Lang
}

export function watchViewerTitle(viewer: Element, options: TextOptions) {
  return watchText(viewer, options, 'title')
}

export function watchViewerText(viewer: Element, options: TextOptions) {
  const stopTitle = watchViewerTitle(viewer, options)
  const stopDescription = watchText(viewer, options, 'description')
  return () => {
    stopTitle?.()
    stopDescription?.()
  }
}

function watchText(
  viewer: Element,
  options: TextOptions,
  field: 'title' | 'description',
) {
  const selector =
    field === 'title' ? '.viewer-title h1' : '.viewer-description'
  const element = viewer.querySelector<HTMLElement>(
    `${selector}[${HOLD_ATTRIBUTE}]`,
  )
  if (!element) return
  const original = element.textContent ?? ''
  const title =
    field === 'title' ? { heading: original, tab: document.title } : null
  const texts = viewerTextRequest(original, options.target, options.caps)
  const { choice, source } = options
  let timer: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    clearTimeout(timer)
    element.removeAttribute(HOLD_ATTRIBUTE)
  }
  if (!texts) {
    release()
    return
  }

  let current = original
  let tab = title?.tab
  let generation = 0
  let automatic = choiceAllowsTranslation(choice.read())
  const matches = () =>
    viewer.isConnected &&
    viewer.contains(element) &&
    element.textContent === current &&
    (tab === undefined || document.title === tab)

  const clearHeight = () => {
    element.style.minHeight = ''
  }
  const show = (answer: readonly string[] | null) => {
    release()
    if (!matches()) return
    const next = title && displayedTitle(title, answer)
    current = next?.heading ?? singleTranslation(answer) ?? original
    const height =
      current === original ? 0 : element.getBoundingClientRect().height
    if (height > 0) element.style.minHeight = `${height}px`
    else clearHeight()
    element.textContent = current
    if (next) {
      document.title = next.tab
      // The browser collapses ASCII whitespace in document.title.
      tab = document.title
    }
    if (current !== original) choice.dispatch({ kind: 'shown' })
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
