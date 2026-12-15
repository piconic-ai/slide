import { READING_TRANSLATION_HOLD_MS } from '../share/reading-translation'
import { choiceAllowsTranslation } from '../share/translation-choice'
import type { createTranslationChoice } from '../share/translation-choice-client'
import { HOLD_ATTRIBUTE } from '../share/viewer-translation-hold'
import type { createTranslationSource } from '../share/viewer-translation-source-client'
import type { Lang } from '../site/i18n'
import { type ReceiveCaps, withinCaps } from '../translations/receive-caps'
import { normalizeSentences } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'

type Options = {
  source: ReturnType<typeof createTranslationSource>
  choice: ReturnType<typeof createTranslationChoice>
  caps: ReceiveCaps
  target: Lang
}

function readPieces(article: HTMLElement, { caps, target }: Options) {
  const nodes: Text[] = []
  for (const span of article.querySelectorAll('span[data-article-piece]')) {
    if (span.childNodes.length !== 1 || !(span.firstChild instanceof Text))
      return null
    nodes.push(span.firstChild)
  }
  const texts = nodes.map((node) => node.data)
  const normalized = normalizeSentences(texts)
  return normalized &&
    withinCaps(texts, caps) &&
    withinCaps(normalized, caps) &&
    worthAsking(normalized, target)
    ? { nodes, texts }
    : null
}

function onApproach(article: HTMLElement, start: (visible: boolean) => void) {
  let observer: IntersectionObserver | undefined
  const stop = () => {
    observer?.disconnect()
    observer = undefined
    window.removeEventListener('resize', check)
  }
  function check() {
    stop()
    const height = window.innerHeight
    const { top, bottom } = article.getBoundingClientRect()
    if (top <= 2 * height && bottom >= -height)
      return start(top < height && bottom > 0)
    article.removeAttribute(HOLD_ATTRIBUTE)
    observer = new IntersectionObserver(
      (entries, current) => {
        if (current !== observer) return
        if (entries.some((entry) => entry.isIntersecting)) check()
      },
      { rootMargin: `${height}px 0px` },
    )
    observer.observe(article)
    window.addEventListener('resize', check)
  }
  check()
  return stop
}

export function watchArticleTranslation(viewer: Element, options: Options) {
  const article = viewer.querySelector<HTMLElement>(
    '.article-text[data-article-translation]',
  )
  if (!article) return
  const pieces = readPieces(article, options)
  if (!pieces) {
    article.removeAttribute(HOLD_ATTRIBUTE)
    return
  }
  const { nodes, texts } = pieces
  const { choice, source } = options
  let current: readonly string[] = texts
  let automatic = choiceAllowsTranslation(choice.read())
  let generation = 0
  let stopApproach: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    clearTimeout(timer)
    article.removeAttribute(HOLD_ATTRIBUTE)
  }
  const matches = () =>
    viewer.isConnected &&
    viewer.contains(article) &&
    nodes.every((node, i) => article.contains(node) && node.data === current[i])
  const clearHeight = () => {
    article.style.minHeight = ''
  }
  const show = (answer: readonly string[] | null) => {
    release()
    if (!matches()) return
    current =
      answer?.length === texts.length && answer.every((s) => s.trim())
        ? answer.map((s) => s.trim())
        : texts
    if (current === texts) clearHeight()
    else article.style.minHeight = `${article.getBoundingClientRect().height}px`
    nodes.forEach((node, i) => {
      if (node.data !== current[i]) node.data = current[i]
    })
    if (current.some((text, i) => text !== texts[i]))
      choice.dispatch({ kind: 'shown' })
  }
  const update = () => {
    const request = ++generation
    stopApproach?.()
    if (!automatic || !matches()) return show(null)
    const known = source.answered(texts)
    if (known !== undefined) return show(known)
    stopApproach = onApproach(article, (visible) => {
      if (!matches()) return release()
      // Keep the initial CSS clock and never hide a visible original again.
      if (!visible && !article.hasAttribute(HOLD_ATTRIBUTE))
        article.setAttribute(HOLD_ATTRIBUTE, '')
      timer = setTimeout(release, READING_TRANSLATION_HOLD_MS)
      void source.get(texts).then((answer) => {
        if (request === generation && automatic) show(answer)
      })
    })
  }
  const unsubscribe = choice.subscribe((state) => {
    const next = choiceAllowsTranslation(state)
    if (next === automatic) return
    automatic = next
    update()
  })
  window.addEventListener('resize', clearHeight)
  update()
  return () => {
    generation++
    stopApproach?.()
    unsubscribe()
    window.removeEventListener('resize', clearHeight)
    release()
  }
}
