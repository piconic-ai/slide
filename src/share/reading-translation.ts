import type { ReadingWindowInput } from './reading-window'
import type { Pending } from './viewer-translation'
import { STREAM_DEADLINE_MS } from './viewer-translation-stream'

export const READING_TRANSLATION_STABLE_MS = 600
export const READING_TRANSLATION_HOLD_MS = 4000

export type ReadingHold =
  | { kind: 'loading' }
  | { kind: 'holding'; deadline: number }
  | { kind: 'visible' }

// A late translation can still be applied after the frame becomes visible.
export function nextReadingHold(
  hold: ReadingHold,
  event: 'page' | 'load' | 'release' | 'timeout',
  now: number,
): ReadingHold {
  if (hold.kind === 'visible') return hold
  if (event === 'release') return { kind: 'visible' }
  if (hold.kind === 'holding')
    return now >= hold.deadline ? { kind: 'visible' } : hold
  if (event === 'timeout') return hold
  return { kind: 'holding', deadline: now + READING_TRANSLATION_HOLD_MS }
}

export type ReadingTranslationView = Readonly<{
  top: number
  bottom: number
  since: number
}>

// scrollTop is relative to the first page, so the header space can make it negative.
export function readingTranslationView(
  { count, scrollTop, viewportHeight, stride }: ReadingWindowInput,
  previous: ReadingTranslationView | null,
  now: number,
): ReadingTranslationView | null {
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    ![scrollTop, viewportHeight, stride, now].every(Number.isFinite) ||
    viewportHeight < 1 ||
    stride <= 0
  )
    return null

  const pageAt = (offset: number) =>
    Math.max(1, Math.min(count, Math.floor(offset / stride) + 1))
  const top = pageAt(scrollTop)
  const bottom = pageAt(scrollTop + viewportHeight - 1)
  if (previous?.top === top && previous.bottom === bottom) return previous
  return { top, bottom, since: now }
}

export type ReadingTranslation =
  | { kind: 'waiting-page' }
  | ({ kind: 'waiting-text' } & Pending)
  | ({ kind: 'queued'; texts: readonly string[] } & Pending)
  | ReadingCandidate
  | { kind: 'failed'; page: number; candidate: ReadingCandidate }
  | ({ kind: 'waiting-answer' } & Pending)
  | ({ kind: 'applying'; texts: readonly string[] } & Pending)
  | { kind: 'translated'; page: number }
  | { kind: 'original'; page: number }

export type ReadingCandidate = Pending & {
  kind: 'stream-queued'
  texts: readonly string[]
  normalized: readonly string[]
}

export function readingQueued(state: ReadingTranslation) {
  return state.kind === 'queued' || state.kind === 'stream-queued'
}

type View = ReadingTranslationView | null

function visible(view: View, page: number) {
  return !!view && page >= view.top && page <= view.bottom
}

export function readingRank(
  view: View,
  range: { first: number; last: number } | null,
  page: number,
) {
  if (!view || !range || !Number.isSafeInteger(page)) return
  if (page < range.first || page > range.last) return
  return visible(view, page) ? 'visible' : 'near'
}

export function readingReturn(previous: View, next: View, page: number) {
  return !!previous && !visible(previous, page) && visible(next, page)
}

export function readingRetry(
  previous: View,
  next: View,
  state: ReadingTranslation,
  seen: boolean,
) {
  if (state.kind !== 'failed' || !seen) return
  if (readingReturn(previous, next, state.page)) return state.candidate.texts
}

export type ReadingFailure = {
  state: Extract<ReadingTranslation, { kind: 'failed' }>
  visit: 'unseen' | 'seen' | 'returned'
}

// Position events can precede the frame's remount. Keep the return until
// extraction consumes it or the page leaves the screen again.
export function readingFailureVisit(
  previous: View,
  next: View,
  { state, visit }: ReadingFailure,
): ReadingFailure['visit'] {
  if (!next) return visit
  if (!visible(next, state.page)) return visit === 'unseen' ? 'unseen' : 'seen'
  if (visit === 'returned') return visit
  return readingRetry(previous, next, state, visit === 'seen')
    ? 'returned'
    : 'seen'
}

export function readingRetryAction(
  failure: ReadingFailure,
  texts: readonly string[],
  answered: boolean,
) {
  const previous = failure.state.candidate.texts
  if (answered || JSON.stringify(previous) !== JSON.stringify(texts))
    return 'forget'
  return failure.visit === 'returned' ? 'advance' : 'keep'
}

// A missing frame may still supply the first visible candidate.
export function readingDelay(
  view: ReadingTranslationView,
  states: readonly ReadingTranslation[],
  now: number,
) {
  // Missing frames share the deadline that starts when the view edges change.
  const elapsed = now - view.since
  const stable = READING_TRANSLATION_STABLE_MS - elapsed
  if (stable > 0) return stable
  const resolved = new Set<number>()
  for (const state of states) {
    if (state.kind === 'waiting-page' || state.kind === 'waiting-text') continue
    if (!visible(view, state.page)) continue
    if (readingQueued(state) || state.kind === 'waiting-answer') return 0
    resolved.add(state.page)
  }
  return resolved.size === view.bottom - view.top + 1
    ? 0
    : Math.max(0, STREAM_DEADLINE_MS - elapsed)
}

export type ReadingTranslationEvent =
  | ({ kind: 'page' } & Pending)
  | ({ kind: 'text'; texts: readonly string[] | null } & Pending)
  | ({ kind: 'sent' } & Pending)
  | ({ kind: 'answer'; texts: readonly string[] | null } & Pending)
  | ({ kind: 'failed'; candidate: ReadingCandidate } & Pending)
  | ({ kind: 'applied' } & Pending)

// The client supplies validated sentences or null when no translation is available.
function withTexts(
  kind: 'queued' | 'applying',
  { id, page, texts }: Pending & { texts: readonly string[] | null },
): ReadingTranslation {
  if (!texts?.length) return { kind: 'original', page }
  return kind === 'queued'
    ? { kind: 'queued', id, page, texts }
    : { kind: 'applying', id, page, texts }
}

export function nextReadingTranslation(
  state: ReadingTranslation,
  event: ReadingTranslationEvent,
): ReadingTranslation {
  const { id, page } = event
  if (state.kind === 'waiting-page' && event.kind === 'page')
    return { kind: 'waiting-text', id, page }
  if (!('id' in state) || state.id !== id || state.page !== page) return state

  switch (event.kind) {
    case 'page':
      return state
    case 'text':
      if (state.kind !== 'waiting-text') return state
      return withTexts('queued', event)
    case 'sent':
      return readingQueued(state) ? { kind: 'waiting-answer', id, page } : state
    case 'answer':
    case 'failed':
      if (state.kind !== 'waiting-answer') return state
      return event.kind === 'failed'
        ? { kind: 'failed', page, candidate: event.candidate }
        : withTexts('applying', event)
    case 'applied':
      return state.kind === 'applying' ? { kind: 'translated', page } : state
  }
}

// Use the buffered reading window before extra frames are retained.
export function readingTranslationPages(
  view: ReadingTranslationView | null,
  range: { first: number; last: number } | null,
  frames: readonly ReadingTranslation[],
  now: number,
): number[] {
  if (!view || !range) return []
  const { top, bottom, since } = view
  const { first, last } = range
  const ordered = 1 <= first && first <= top && top <= bottom && bottom <= last
  if (
    !ordered ||
    ![first, top, bottom, last].every(Number.isSafeInteger) ||
    !Number.isFinite(now - since) ||
    now - since < READING_TRANSLATION_STABLE_MS
  )
    return []

  const queued = new Set<number>()
  const handled = new Set<number>()
  for (const frame of frames) {
    if (frame.kind === 'waiting-page' || frame.kind === 'waiting-text') continue
    if (readingQueued(frame)) queued.add(frame.page)
    else handled.add(frame.page)
  }
  const distance = (page: number) => Math.max(0, top - page, page - bottom)
  return [...queued]
    .filter(
      (page) =>
        Number.isInteger(page) &&
        page >= first &&
        page <= last &&
        !handled.has(page),
    )
    .sort((a, b) => distance(a) - distance(b) || a - b)
}
