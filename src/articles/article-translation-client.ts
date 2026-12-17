import { READING_TRANSLATION_HOLD_MS } from '../share/reading-translation'
import { choiceAllowsTranslation } from '../share/translation-choice'
import type { createTranslationChoice } from '../share/translation-choice-client'
import { HOLD_ATTRIBUTE } from '../share/viewer-translation-hold'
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
  phase: 'distant' | 'waiting' | 'done'
  seen: boolean
  visibility?: IntersectionObserver
  timer?: ReturnType<typeof setTimeout>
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
      phase: 'distant',
      seen: false,
    })
  }
  return batches
}

function release(batch: Batch) {
  clearTimeout(batch.timer)
  for (const target of batch.targets) target.removeAttribute(HOLD_ATTRIBUTE)
}

function stopWatchingOriginal(batch: Batch) {
  batch.visibility?.disconnect()
  batch.visibility = undefined
}

function watchOriginal(batch: Batch) {
  if (batch.seen || batch.visibility) return
  batch.visibility = new IntersectionObserver(
    (entries, observer) => {
      if (observer !== batch.visibility) return
      if (entries.some((entry) => entry.isIntersecting)) {
        batch.seen = true
        stopWatchingOriginal(batch)
      }
    },
    { rootMargin: '0px' },
  )
  for (const target of batch.targets) batch.visibility.observe(target)
}

function distance(
  batch: Batch,
  height: number,
  intersections?: Map<Element, IntersectionObserverEntry>,
) {
  let nearest = Infinity
  for (const target of batch.targets) {
    const entry = intersections?.get(target)
    // Trust the observer at the margin, even with fractional coordinates.
    if (entry) {
      nearest = Math.min(nearest, height)
      if (!entry.boundingClientRect) continue
    }
    const { top, bottom } = entry
      ? entry.boundingClientRect
      : target.getBoundingClientRect()
    if (top < height && bottom > 0) return -1
    nearest = Math.min(nearest, Math.max(top - height, -bottom))
  }
  return nearest
}

function approach(batch: Batch, gap: number) {
  if (batch.phase !== 'distant') return
  if (gap > window.innerHeight) return release(batch)
  batch.phase = 'waiting'
  // Keep the initial CSS clock. Never hide an already visible original.
  if (batch.seen) return
  for (const target of batch.targets)
    if (!target.hasAttribute(HOLD_ATTRIBUTE))
      target.setAttribute(HOLD_ATTRIBUTE, '')
  batch.timer = setTimeout(() => {
    release(batch)
    watchOriginal(batch)
  }, READING_TRANSLATION_HOLD_MS)
}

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
    article.removeAttribute(HOLD_ATTRIBUTE)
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
    if (!translationHalted(failures) && batches.some((b) => b.phase !== 'done'))
      return
    settled = true
    options.onUntranslated?.('article')
  }
  let observer: IntersectionObserver | undefined
  const matches = (batch: Batch) =>
    viewer.isConnected &&
    viewer.contains(article) &&
    batch.nodes.every(
      (node, i) => article.contains(node) && node.data === batch.current[i],
    )

  const show = (batch: Batch, answer: readonly string[] | null) => {
    release(batch)
    batch.phase = 'done'
    if (!matches(batch)) return
    const { nodes, texts } = batch
    const current = completeTranslation(answer, texts.length)
      ? answer.map((text, i) =>
          translatedPiece(options.target, texts[i], batch.adjacent[i], text),
        )
      : texts
    if (current === texts) watchOriginal(batch)
    else stopWatchingOriginal(batch)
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

  const check = (intersections?: Map<Element, IntersectionObserverEntry>) => {
    if (!automatic || translationHalted(failures)) return
    let next: Batch | undefined
    let nearest = Infinity
    for (const batch of batches) {
      if (batch.phase === 'done') continue
      if (!matches(batch)) {
        show(batch, null)
        continue
      }
      const gap = distance(batch, window.innerHeight, intersections)
      approach(batch, gap)
      if (gap <= window.innerHeight && gap < nearest) {
        nearest = gap
        next = batch
      }
    }
    if (pending === undefined && next) request(next)
    else if (!next) settleUntranslated()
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
      if (translationHalted(failures)) {
        for (const other of batches)
          if (other.phase === 'waiting') show(other, null)
        settleUntranslated()
        return
      }
      check()
    }
    const timer = setTimeout(() => finish(null), ARTICLE_REQUEST_TIMEOUT_MS)
    pending = timer
    outstanding++
    void source.get(batch.texts).then((answer) => {
      outstanding--
      if (pending === timer) return finish(answer)
      // A late reply must never release the next request or change its count.
      if (!automatic) return
      if (batch.phase === 'done' && answer) show(batch, answer)
      settleUntranslated()
    })
  }

  const observe = () => {
    observer?.disconnect()
    observer = new IntersectionObserver(
      (entries, current) => {
        if (current !== observer) return
        const intersections = new Map<Element, IntersectionObserverEntry>()
        for (const entry of entries)
          if (entry.isIntersecting)
            intersections.set(entry.target ?? article, entry)
        check(intersections)
      },
      { rootMargin: `${window.innerHeight}px 0px` },
    )
    for (const batch of batches)
      for (const target of batch.targets) observer.observe(target)
    check()
  }

  const update = () => {
    observer?.disconnect()
    observer = undefined
    if (!automatic) article.style.minHeight = ''
    for (const batch of batches) {
      stopWatchingOriginal(batch)
      const known = automatic ? source.answered(batch.texts) : null
      if (known !== undefined) show(batch, known)
      else batch.phase = 'distant'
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
    if (next)
      for (const batch of batches)
        if (distance(batch, window.innerHeight) < 0) batch.seen = true
    automatic = next
    update()
  })
  // Transfer the initial hold without interrupting the animation on each span.
  if (
    batches[0].targets[0] !== article &&
    article.hasAttribute(HOLD_ATTRIBUTE)
  ) {
    for (const batch of batches)
      for (const target of batch.targets)
        target.setAttribute(HOLD_ATTRIBUTE, '')
    article.removeAttribute(HOLD_ATTRIBUTE)
  }
  // A jump can bring an unseen batch on screen before the observer runs.
  let frame: number | undefined
  const jump = () => {
    if (!automatic || frame !== undefined) return
    // Hold on the first scroll, before any already queued paint observers.
    check()
    frame = requestAnimationFrame(() => {
      frame = undefined
    })
  }
  window.addEventListener('scroll', jump)
  window.addEventListener('resize', resize)
  update()
  return () => {
    automatic = false
    clearTimeout(pending)
    if (frame !== undefined) cancelAnimationFrame(frame)
    observer?.disconnect()
    unsubscribe()
    window.removeEventListener('resize', resize)
    window.removeEventListener('scroll', jump)
    batches.forEach(stopWatchingOriginal)
    batches.forEach(release)
  }
}
