import type { ReadingWindowInput } from './reading-window'
import type { Pending } from './viewer-translation'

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
  | ({ kind: 'waiting-answer' } & Pending)
  | ({ kind: 'applying'; texts: readonly string[] } & Pending)
  | { kind: 'translated'; page: number }
  | { kind: 'original'; page: number }

export type ReadingTranslationEvent =
  | ({ kind: 'page' } & Pending)
  | ({ kind: 'text'; texts: readonly string[] | null } & Pending)
  | ({ kind: 'sent' } & Pending)
  | ({ kind: 'answer'; texts: readonly string[] | null } & Pending)
  | ({ kind: 'applied' } & Pending)

// The client supplies validated sentences or null when no translation is available.
function withTexts(
  kind: 'queued' | 'applying',
  { id, page, texts }: Pending & { texts: readonly string[] | null },
): ReadingTranslation {
  return texts?.length ? { kind, id, page, texts } : { kind: 'original', page }
}

export function nextReadingTranslation(
  state: ReadingTranslation,
  event: ReadingTranslationEvent,
): ReadingTranslation {
  const { id, page } = event
  if (state.kind === 'waiting-page')
    return event.kind === 'page' ? { kind: 'waiting-text', id, page } : state
  if (!('id' in state) || state.id !== id || state.page !== page) return state

  switch (event.kind) {
    case 'page':
      return state
    case 'text':
      if (state.kind !== 'waiting-text') return state
      return withTexts('queued', event)
    case 'sent':
      return state.kind === 'queued'
        ? { kind: 'waiting-answer', id, page }
        : state
    case 'answer':
      if (state.kind !== 'waiting-answer') return state
      return withTexts('applying', event)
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
    if (frame.kind === 'queued') queued.add(frame.page)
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
