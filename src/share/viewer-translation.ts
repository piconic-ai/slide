import {
  TEXT_MESSAGE,
  TRANSLATED_MESSAGE,
  TRANSLATION_REJECTED,
} from '../pages/translation'
import type { Lang } from '../site/i18n'
import { type ReceiveCaps, withinCaps } from '../translations/receive-caps'
import { normalizeSentences } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'
import { MAX_PAGE } from './path'

export type Pending = Readonly<{ id: string; page: number }>

export function inFullscreen(
  state: Readonly<{
    fullscreenElement: unknown
    frame: unknown
    pseudo: boolean
    reading: boolean
  }>,
): boolean {
  return (
    state.pseudo ||
    state.reading ||
    (state.fullscreenElement !== null &&
      state.fullscreenElement === state.frame)
  )
}

export function labelToSend(
  shown: boolean,
  fullscreen: boolean,
  label: string,
): string | null {
  return shown && fullscreen ? label : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isStringList(value: unknown): value is readonly string[] {
  if (!Array.isArray(value)) return false
  for (const text of value) {
    if (typeof text !== 'string') return false
  }
  return true
}

export function pageOfMessage(data: unknown): number | null {
  if (!isRecord(data) || data.type !== 'slide:page') return null
  const page = data.page
  return typeof page === 'number' &&
    Number.isInteger(page) &&
    page >= 1 &&
    page <= MAX_PAGE
    ? page
    : null
}

type Options = Readonly<{ caps: ReceiveCaps; target: Lang }>
type SentenceResult =
  | { kind: 'unrelated' }
  | { kind: 'invalid' }
  | { kind: 'excluded' }
  | { kind: 'send'; texts: readonly string[]; normalized: readonly string[] }

export function classifySentences(
  data: unknown,
  pending: Pending,
  options: Options,
): SentenceResult {
  const message = pendingMessage(data, pending)
  if (!message) return { kind: 'unrelated' }
  const texts = message.texts
  if (!isStringList(texts) || !withinCaps(texts, options.caps))
    return { kind: 'invalid' }
  if (!texts.length) return { kind: 'excluded' }
  const normalized = normalizeSentences(texts)
  if (!normalized) return { kind: 'invalid' }
  return worthAsking(normalized, options.target)
    ? { kind: 'send', texts, normalized }
    : { kind: 'excluded' }
}

export function sentencesToSend(
  data: unknown,
  pending: Pending,
  options: Options,
): readonly string[] | null {
  const result = classifySentences(data, pending, options)
  return result.kind === 'send' ? result.texts : null
}

/** The slides answered the question that was asked, whatever the sentences are. */
export function answersPending(data: unknown, pending: Pending): boolean {
  return pendingMessage(data, pending) !== null
}

function pendingMessage(data: unknown, pending: Pending) {
  return isRecord(data) &&
    data.type === TEXT_MESSAGE &&
    data.id === pending.id &&
    data.page === pending.page
    ? data
    : null
}

export function saysTranslated(data: unknown, pending: Pending): boolean {
  return (
    isRecord(data) && data.type === TRANSLATED_MESSAGE && data.id === pending.id
  )
}

export function saysRejected(data: unknown, pending: Pending): boolean {
  return (
    isRecord(data) &&
    data.type === TRANSLATION_REJECTED &&
    data.id === pending.id
  )
}

export function textsOfResponse(
  body: unknown,
  count: number,
): readonly string[] | null {
  if (!isRecord(body) || body.translated !== true) return null
  const texts = body.texts
  return isStringList(texts) && texts.length === count ? texts : null
}
