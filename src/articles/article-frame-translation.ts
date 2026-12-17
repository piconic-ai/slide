import {
  classifySentences,
  pageOfMessage,
  saysRejected,
  saysTranslated,
  type Pending,
} from '../share/viewer-translation'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'

// Frame replies and loads (F50-AC211) share this default until the owner sets a deadline.
export const ARTICLE_FRAME_WAIT_MS = 15_000

// One extraction per document and choice. Even repeated embeds have distinct ids.
type Key = Pending &
  Readonly<{
    frame: number
    origin: string
    document: number
    selection: number
    target: Lang
  }>

type Asking = {
  kind: 'asking'
  key: Key
  originals: readonly string[]
  normalized: readonly string[]
}

export type FrameState =
  | { kind: 'waiting-page'; key: Key }
  | { kind: 'waiting-text'; key: Key }
  | Asking
  | {
      kind: 'waiting-ack'
      key: Key
      originals: readonly string[]
      texts: readonly string[]
    }
  | { kind: 'translated'; key: Key }
  | { kind: 'original'; key: Key }
  | { kind: 'excluded'; key: Key }
  | {
      kind: 'failed'
      key: Key
      reason: 'page' | 'invalid' | 'unknown' | 'count' | 'timeout' | 'rejected'
    }

export type FrameEvent =
  | { kind: 'load'; id: string }
  | { kind: 'choice'; automatic: boolean; id: string }
  | { kind: 'message'; data: unknown; caps: ReceiveCaps; marked?: boolean }
  | { kind: 'answer'; request: Asking; texts: readonly string[] | null }
  | { kind: 'excluded'; request: Asking }
  | { kind: 'timeout'; pending: FrameState }

export function framePending(state: FrameState): boolean {
  return (
    state.kind === 'waiting-page' ||
    state.kind === 'waiting-text' ||
    state.kind === 'asking' ||
    state.kind === 'waiting-ack'
  )
}

function receive(
  state: FrameState,
  data: unknown,
  caps: ReceiveCaps,
  marked = false,
): FrameState {
  if (!framePending(state) && state.kind !== 'translated') return state
  const { key } = state
  const page = pageOfMessage(data)
  if (page !== null) {
    if (page !== key.page) return { kind: 'failed', key, reason: 'page' }
    return state.kind === 'waiting-page' ? { kind: 'waiting-text', key } : state
  }
  if (state.kind === 'waiting-ack' && saysTranslated(data, key))
    return { kind: 'translated', key }
  if (marked && state.kind === 'waiting-ack' && saysRejected(data, key))
    return { kind: 'failed', key, reason: 'rejected' }
  if (state.kind !== 'waiting-text') return state
  const result = classifySentences(data, key, { caps, target: key.target })
  switch (result.kind) {
    case 'unrelated':
      return state
    case 'invalid':
      return { kind: 'failed', key, reason: 'invalid' }
    case 'excluded':
      return { kind: 'excluded', key }
    case 'send':
      return {
        kind: 'asking',
        key,
        originals: result.texts,
        normalized: result.normalized,
      }
  }
}

function answered(state: Asking, texts: readonly string[] | null): FrameState {
  const { key, originals } = state
  // The shared source cannot distinguish a refusal from a transport failure.
  if (texts === null) return { kind: 'failed', key, reason: 'unknown' }
  if (texts.length !== originals.length)
    return { kind: 'failed', key, reason: 'count' }
  return { kind: 'waiting-ack', key, originals, texts }
}

export function nextFrameTranslation(
  state: FrameState,
  event: FrameEvent,
): FrameState {
  const { key } = state
  switch (event.kind) {
    case 'load':
      return {
        kind: state.kind === 'original' ? 'original' : 'waiting-page',
        key: { ...key, document: key.document + 1, id: event.id },
      }
    case 'choice':
      if (event.automatic === (state.kind !== 'original')) return state
      return {
        kind: event.automatic ? 'waiting-page' : 'original',
        key: { ...key, selection: key.selection + 1, id: event.id },
      }
    case 'message':
      return receive(state, event.data, event.caps, event.marked)
    case 'excluded':
    case 'answer':
      // Identity covers the entire request, including the original sentences.
      if (state.kind !== 'asking' || state !== event.request) return state
      if (event.kind === 'excluded') return { kind: 'excluded', key }
      return answered(state, event.texts)
    case 'timeout':
      return state === event.pending && framePending(state)
        ? { kind: 'failed', key, reason: 'timeout' }
        : state
  }
}
