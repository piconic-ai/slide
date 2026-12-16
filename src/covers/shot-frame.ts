import { html } from 'hono/html'
import { PAGE_MESSAGE, PAGE_REQUEST } from '../pages/script'
import { TEXT_MESSAGE, TEXT_REQUEST } from '../pages/translation'
import {
  answersPending,
  pageOfMessage,
  sentencesToSend,
} from '../share/viewer-translation'
import type { ReceiveCaps } from '../translations/receive-caps'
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
  const origin = new URL(deck).origin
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
  return allowed && new URL(request.url).origin !== frame.viewer
    ? 'continue'
    : 'abort'
}

export type FrameState =
  | { kind: 'page' }
  | { kind: 'text'; id: string }
  | { kind: 'done'; texts: readonly string[] | null }

export function frameQuestion(
  frame: ShotFrame,
  state: Exclude<FrameState, { kind: 'done' }>,
) {
  return {
    origin: frame.origin,
    page: frame.page,
    pageType: PAGE_MESSAGE,
    textType: TEXT_MESSAGE,
    message:
      state.kind === 'page'
        ? { type: PAGE_REQUEST }
        : { type: TEXT_REQUEST, id: state.id },
  }
}

export function nextFrameState(
  state: FrameState,
  frame: ShotFrame,
  reply: { fromFrame: boolean; origin: string; data: unknown },
  nonce: string,
  caps: ReceiveCaps,
): FrameState {
  if (
    state.kind === 'done' ||
    !reply.fromFrame ||
    reply.origin !== frame.origin
  )
    return state
  const page = pageOfMessage(reply.data)
  if (page !== null && page !== frame.page) return { kind: 'done', texts: null }
  if (state.kind === 'page')
    return page === frame.page ? { kind: 'text', id: `shot-${nonce}` } : state
  const pending = { id: state.id, page: frame.page }
  if (!answersPending(reply.data, pending)) return state
  const texts = sentencesToSend(reply.data, pending, { caps, target: 'en' })
  return { kind: 'done', texts }
}
