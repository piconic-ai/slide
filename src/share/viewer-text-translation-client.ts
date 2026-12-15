import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { READING_TRANSLATION_HOLD_MS } from './reading-translation'
import { choiceAllowsTranslation } from './translation-choice'
import type { createTranslationChoice } from './translation-choice-client'
import { displayedTitle, titleRequest } from './viewer-text-translation'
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
          animation instanceof CSSAnimation &&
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

export function watchViewerTitle(
  viewer: Element,
  options: {
    source: ReturnType<typeof createTranslationSource>
    choice: ReturnType<typeof createTranslationChoice>
    caps: ReceiveCaps
    target: Lang
  },
) {
  const heading = viewer.querySelector<HTMLElement>(
    `.viewer-title h1[${HOLD_ATTRIBUTE}]`,
  )
  if (!heading) return
  const original = { heading: heading.textContent ?? '', tab: document.title }
  const texts = titleRequest(original.heading, options.target, options.caps)
  const { choice, source } = options
  let timer: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    clearTimeout(timer)
    heading.removeAttribute(HOLD_ATTRIBUTE)
  }
  if (!texts) {
    release()
    return
  }

  let current = original
  let generation = 0
  let automatic = choiceAllowsTranslation(choice.read())
  const matches = () =>
    viewer.isConnected &&
    viewer.contains(heading) &&
    heading.textContent === current.heading &&
    document.title === current.tab

  const clearHeight = () => {
    heading.style.minHeight = ''
  }
  const show = (answer: readonly string[] | null) => {
    release()
    if (!matches()) return
    const next = displayedTitle(original, answer)
    const height =
      next === original ? 0 : heading.getBoundingClientRect().height
    if (height > 0) heading.style.minHeight = `${height}px`
    else clearHeight()
    heading.textContent = next.heading
    document.title = next.tab
    // The browser collapses ASCII whitespace in document.title.
    current = { ...next, tab: document.title }
    if (current.heading !== original.heading) choice.dispatch({ kind: 'shown' })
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
