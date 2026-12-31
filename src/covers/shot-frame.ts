import { html } from 'hono/html'
import { PAGE_MESSAGE, PAGE_REQUEST } from '../pages/script'
import {
  TEXT_MESSAGE,
  TEXT_REQUEST,
  TRANSLATED_MESSAGE,
  TRANSLATION_MESSAGE,
} from '../pages/translation'
import { MAX_PAGE } from '../share/path'
import {
  answersPending,
  pageOfMessage,
  sentencesToSend,
} from '../share/viewer-translation'
import type { Lang } from '../site/i18n'
import { type ReceiveCaps, withinCaps } from '../translations/receive-caps'
import { normalizeSentences } from '../translations/sentences'
import {
  MAX_SHOT_PAGE,
  shotLocation,
  shotOptions,
  shotRequestAllowed,
  type ShotRequest,
  type ShotTarget,
} from './shot'

export function shotFrame(viewer: string, deck: string, target: ShotTarget) {
  const page = target.kind === 'cover' ? 1 : target.page
  if (!Number.isInteger(page) || page < 1 || page > MAX_SHOT_PAGE) return null
  const { origin, protocol } = new URL(deck)
  if (protocol !== 'http:' && protocol !== 'https:') return null
  const parent = new URL('/_internal/shot-frame', viewer)
  if (parent.origin === origin) return null
  const src = origin + shotLocation(target)
  const { width, height } = shotOptions(src).viewport
  const body = html`<!doctype html>
    <style>
      body {
        margin: 0;
        overflow: hidden;
      }
      iframe {
        display: block;
        border: 0;
      }
    </style>
    <iframe
      width="${width}"
      height="${height}"
      sandbox="allow-scripts allow-same-origin"
      referrerpolicy="no-referrer"
      src="${src}"
    ></iframe>`.toString()
  const csp = `default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline'`
  return { url: parent.href, viewer: parent.origin, origin, page, body, csp }
}

export type ShotFrame = NonNullable<ReturnType<typeof shotFrame>>

function normalizedOrigin(value: string) {
  const url = new URL(value)
  url.hostname = url.hostname.replace(/\.$/, '')
  return url.origin
}

export function frameAction(
  frame: ShotFrame,
  request: ShotRequest,
  first: boolean,
  directChild: boolean,
) {
  if (request.mainFrame && request.navigation) {
    return first && request.url === frame.url && request.method === 'GET'
      ? 'respond'
      : 'abort'
  }
  // Apply the original top-level navigation restriction to the slide frame.
  const allowed = shotRequestAllowed(
    { ...request, mainFrame: directChild },
    frame.origin,
  )
  if (!allowed) return 'abort'
  return normalizedOrigin(request.url) === normalizedOrigin(frame.viewer)
    ? 'abort'
    : 'continue'
}

export const failedShot = { kind: 'unavailable', reason: 'failed' } as const

export type FrameResult = { total?: number } & (
  | { kind: 'texts'; id: string; texts: string[] }
  | { kind: 'not-needed'; reason: 'no-text' | 'too-many' | 'same-language' }
  | typeof failedShot
)

export function frameTotal(
  frame: ShotFrame,
  reply: { fromFrame: boolean; origin: string; data: unknown },
): number | undefined {
  const { data } = reply
  if (!reply.fromFrame || reply.origin !== frame.origin) return
  const page = pageOfMessage(data)
  if (!page || !data || typeof data !== 'object' || !('total' in data)) return
  const { total } = data
  if (
    typeof total === 'number' &&
    Number.isInteger(total) &&
    total >= page &&
    total <= MAX_PAGE
  )
    return total
}

type Waiting = { kind: 'page' } | { kind: 'text'; id: string }
export type FrameState = Waiting | FrameResult

export function frameQuestion(
  frame: ShotFrame,
  state:
    | Waiting
    | { kind: 'apply'; id: string; texts: readonly string[] }
    | { kind: 'check' },
  caps: ReceiveCaps,
) {
  const base = {
    caps,
    origin: frame.origin,
    page: frame.page,
    pageType: PAGE_MESSAGE,
    textType: TEXT_MESSAGE,
    phase: state.kind,
  }
  switch (state.kind) {
    case 'page':
    case 'check':
      return { ...base, reply: PAGE_MESSAGE, message: { type: PAGE_REQUEST } }
    case 'text':
      return {
        ...base,
        reply: TEXT_MESSAGE,
        message: { type: TEXT_REQUEST, id: state.id },
      }
    case 'apply':
      return {
        ...base,
        reply: TRANSLATED_MESSAGE,
        message: {
          type: TRANSLATION_MESSAGE,
          id: state.id,
          texts: state.texts,
        },
      }
  }
}

export function nextFrameState(
  state: FrameState,
  frame: ShotFrame,
  reply: { fromFrame: boolean; origin: string; data: unknown },
  nonce: string,
  caps: ReceiveCaps,
  language: Lang,
): FrameState {
  if (
    (state.kind !== 'page' && state.kind !== 'text') ||
    !reply.fromFrame ||
    reply.origin !== frame.origin
  )
    return state
  const page = pageOfMessage(reply.data)
  if (page !== null && page !== frame.page) return failedShot
  if (state.kind === 'page')
    return page === frame.page ? { kind: 'text', id: `shot-${nonce}` } : state
  const pending = { id: state.id, page: frame.page }
  if (page === frame.page) return state
  if (!answersPending(reply.data, pending)) return failedShot
  const texts = sentencesToSend(reply.data, pending, { caps, target: language })
  if (texts) return { kind: 'texts', id: state.id, texts: [...texts] }
  return classifySkipped(reply.data, caps)
}

function classifySkipped(data: unknown, caps: ReceiveCaps): FrameResult {
  if (!data || typeof data !== 'object' || !('texts' in data)) return failedShot
  const { texts } = data
  if (
    texts === 'too-many' ||
    (Array.isArray(texts) && texts.length > caps.maxSentences)
  )
    return { kind: 'not-needed', reason: 'too-many' }
  if (!Array.isArray(texts)) return failedShot
  for (const text of texts) {
    if (typeof text !== 'string') return failedShot
  }
  if (!texts.length) return { kind: 'not-needed', reason: 'no-text' }
  // Distinguish a valid list rejected by worthAsking from malformed text.
  return withinCaps(texts, caps) && normalizeSentences(texts)
    ? { kind: 'not-needed', reason: 'same-language' }
    : failedShot
}
