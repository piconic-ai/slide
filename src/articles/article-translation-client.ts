import { choiceAllowsTranslation } from '../share/translation-choice'
import type { createTranslationChoice } from '../share/translation-choice-client'
import type { createTranslationSource } from '../share/viewer-translation-source-client'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'
import {
  articleTranslationBatches,
  translatedPiece,
} from './article-translation-batches'
import {
  completeTranslation,
  translationFailures,
  translationHalted,
} from './article-translation-breaker'

const ARTICLE_REQUEST_TIMEOUT_MS = 15_000

type Options = {
  onUntranslated?: (target: 'article') => void
  source: Pick<ReturnType<typeof createTranslationSource>, 'answered' | 'get'>
  choice: ReturnType<typeof createTranslationChoice>
  caps: ReceiveCaps
  target: Lang
}

type Batch = {
  nodes: Text[]
  adjacent: boolean[]
  targets: HTMLElement[]
  texts: string[]
  current: readonly string[]
  /** It has been given a translation, or refused one. */
  isAnswered: boolean
}

function readBatches(article: HTMLElement, { caps, target }: Options): Batch[] {
  const spans = Array.from(
    article.querySelectorAll<HTMLElement>('span[data-article-piece]'),
  )
  const nodes: Text[] = []
  for (const span of spans) {
    if (span.childNodes.length !== 1 || !(span.firstChild instanceof Text))
      return []
    nodes.push(span.firstChild)
  }
  const groups = articleTranslationBatches(
    nodes.map((node) => node.data),
    caps,
  )
  const batches: Batch[] = []
  for (const group of groups) {
    // Only the server splits nodes. Never overwrite an unmatched range.
    if (group.some(({ node, text }) => nodes[node].data !== text)) continue
    const texts = group.map((piece) => piece.text)
    if (!worthAsking(texts.map(normalizeSentence), target)) continue
    batches.push({
      nodes: group.map(({ node }) => nodes[node]),
      // Only consecutive marks without intervening markup or whitespace
      // continue the same original text node.
      adjacent: group.map(
        ({ node }) =>
          node + 1 < spans.length &&
          spans[node].nextSibling === spans[node + 1],
      ),
      targets:
        groups.length === 1 ? [article] : group.map(({ node }) => spans[node]),
      texts,
      current: texts,
      isAnswered: false,
    })
  }
  return batches
}

/** How far a batch is from the window, in pixels; less than none while it is on screen. */
function distance(batch: Batch) {
  let nearest = Infinity
  for (const target of batch.targets) {
    const { top, bottom } = target.getBoundingClientRect()
    if (top < window.innerHeight && bottom > 0) return -1
    nearest = Math.min(nearest, Math.max(top - window.innerHeight, -bottom))
  }
  return nearest
}

/**
 * Replaces the text of an article by its translation, batch by batch as the reader
 * comes near. Until then it is there in the words of the author (F50-AC291).
 */
export function watchArticleTranslation(viewer: Element, options: Options) {
  const article = viewer.querySelector<HTMLElement>(
    '.article-text[data-article-translation]',
  )
  if (!article) {
    options.onUntranslated?.('article')
    return
  }
  const batches = readBatches(article, options)
  if (!batches.length) {
    options.onUntranslated?.('article')
    return
  }
  const { choice, source } = options
  let automatic = choiceAllowsTranslation(choice.read())
  let pending: ReturnType<typeof setTimeout> | undefined
  // A timeout frees the next batch, but its request can still deliver a translation.
  let outstanding = 0
  let failures = 0
  let settled = false
  const settleUntranslated = () => {
    if (settled || outstanding > 0) return
    if (!translationHalted(failures) && batches.some((b) => !b.isAnswered))
      return
    settled = true
    options.onUntranslated?.('article')
  }
  let observer: IntersectionObserver | undefined
  /** How near a batch is asked for: one screen, as high as it was when they were last observed. */
  let reach = 0
  const matches = (batch: Batch) =>
    viewer.isConnected &&
    viewer.contains(article) &&
    batch.nodes.every(
      (node, i) => article.contains(node) && node.data === batch.current[i],
    )

  const show = (batch: Batch, answer: readonly string[] | null) => {
    batch.isAnswered = true
    if (!matches(batch)) return
    const { nodes, texts } = batch
    const current = completeTranslation(answer, texts.length)
      ? answer.map((text, i) =>
          translatedPiece(options.target, texts[i], batch.adjacent[i], text),
        )
      : texts
    if (current !== texts && !article.style.minHeight)
      article.style.minHeight = `${article.getBoundingClientRect().height}px`
    batch.current = current
    nodes.forEach((node, i) => {
      if (node.data !== current[i]) node.data = current[i]
    })
    if (current.some((text, i) => text !== texts[i])) {
      settled = true
      choice.dispatch({ kind: 'shown' })
    }
  }

  const check = () => {
    if (!automatic || pending !== undefined || translationHalted(failures))
      return
    let next: Batch | undefined
    let nearest = Infinity
    for (const batch of batches) {
      if (batch.isAnswered) continue
      if (!matches(batch)) {
        show(batch, null)
        continue
      }
      const gap = distance(batch)
      // The two differ by less than a pixel.
      if (gap <= reach + 1 && gap < nearest) {
        nearest = gap
        next = batch
      }
    }
    if (next) request(next)
    else settleUntranslated()
  }

  const request = (batch: Batch) => {
    const cached = source.answered(batch.texts) !== undefined
    const finish = (answer: readonly string[] | null) => {
      clearTimeout(timer)
      pending = undefined
      if (!automatic) return
      if (!cached)
        failures = translationFailures(failures, answer, batch.texts.length)
      show(batch, answer)
      if (translationHalted(failures)) settleUntranslated()
      // The answer may have moved the others, and the browser may move them back with
      // the next frame, of which an observer that has told of them says nothing.
      else observe()
    }
    const timer = setTimeout(() => finish(null), ARTICLE_REQUEST_TIMEOUT_MS)
    pending = timer
    outstanding++
    void source.get(batch.texts).then((answer) => {
      outstanding--
      if (pending === timer) return finish(answer)
      // A late reply must never release the next request or change its count.
      if (!automatic) return
      if (batch.isAnswered && answer) show(batch, answer)
      settleUntranslated()
    })
  }

  const observe = () => {
    observer?.disconnect()
    reach = window.innerHeight
    observer = new IntersectionObserver(
      (_, current) => {
        if (current === observer) check()
      },
      { rootMargin: `${reach}px 0px` },
    )
    for (const batch of batches)
      if (!batch.isAnswered)
        for (const target of batch.targets) observer.observe(target)
    check()
  }

  const update = () => {
    observer?.disconnect()
    observer = undefined
    if (!automatic) article.style.minHeight = ''
    for (const batch of batches) {
      const known = automatic ? source.answered(batch.texts) : null
      if (known !== undefined) show(batch, known)
      else batch.isAnswered = false
    }
    if (automatic) observe()
  }
  const resize = () => {
    article.style.minHeight = ''
    if (automatic) observe()
  }
  const unsubscribe = choice.subscribe((state) => {
    const next = choiceAllowsTranslation(state)
    if (next === automatic) return
    failures = 0
    settled = false
    automatic = next
    update()
  })
  window.addEventListener('resize', resize)
  update()
  return () => {
    automatic = false
    clearTimeout(pending)
    observer?.disconnect()
    unsubscribe()
    window.removeEventListener('resize', resize)
  }
}
