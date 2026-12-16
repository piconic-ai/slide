import type { Lang } from '../site/i18n'

export type StreamEvent =
  | Readonly<{
      event: 'page'
      page: number
      status: 'translated'
      source: Lang
      texts: readonly string[]
    }>
  /** Decided not to translate. The language is there when it was judged. */
  | Readonly<{
      event: 'page'
      page: number
      status: 'skipped'
      source?: Lang | 'other'
    }>
  | Readonly<{ event: 'page'; page: number; status: 'failed' }>
  /** Every number of the request has been handled, failures included. */
  | Readonly<{ event: 'done' }>
  /** The request cannot go on. Carries nothing about why. */
  | Readonly<{ event: 'error' }>

function eventData(event: StreamEvent) {
  if (event.event !== 'page') return {}
  const { page, status } = event
  switch (event.status) {
    case 'translated':
      return { page, status, source: event.source, texts: event.texts }
    case 'skipped':
      return { page, status, source: event.source }
    case 'failed':
      return { page, status }
  }
}

export function encodeEvent(event: StreamEvent): string {
  return `event: ${event.event}\ndata: ${JSON.stringify(eventData(event))}\n\n`
}

export type EventBuffer =
  | Readonly<{ kind: 'collecting'; carry: string }>
  | Readonly<{ kind: 'skipping'; carry: string }>
export const EMPTY_EVENTS: EventBuffer = { kind: 'collecting', carry: '' }
export type RawEvent = Readonly<{ name: string; data: string }>

// Allow twice the 32,768 UTF-16 units of a model line for the SSE envelope
// and re-encoding, but bound memory if the blank line never arrives.
const MAX_EVENT_CHARS = 65_536

function readFields(block: string): RawEvent | null {
  let name = 'message'
  const data: string[] = []
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) name = line.slice(6).replace(/^ /, '')
    if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
  return data.length ? { name, data: data.join('\n') } : null
}

function remainder(carry: string, skipping: boolean): EventBuffer {
  if (!skipping && carry.length <= MAX_EVENT_CHARS)
    return { kind: 'collecting', carry }
  // A split CRLF separator can leave up to three characters pending.
  const suffix = carry.slice(-3).match(/(?:\r?\n\r?|\r)$/)?.[0] ?? ''
  if (!skipping && carry.length - suffix.length <= MAX_EVENT_CHARS)
    return { kind: 'collecting', carry }
  // Do not interpret the tail of a discarded event as a new event.
  return { kind: 'skipping', carry: suffix }
}

export function nextEvents(
  state: EventBuffer,
  text: string,
): Readonly<{ state: EventBuffer; events: readonly RawEvent[] }> {
  const input = state.carry + text
  const events: RawEvent[] = []
  let start = 0
  let skipping = state.kind === 'skipping'
  for (const separator of input.matchAll(/\r?\n\r?\n/g)) {
    const end = separator.index
    if (!skipping && end - start <= MAX_EVENT_CHARS) {
      const event = readFields(input.slice(start, end))
      if (event) events.push(event)
    }
    start = end + separator[0].length
    skipping = false
  }
  return { state: remainder(input.slice(start), skipping), events }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTranslation(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((text) => typeof text === 'string' && text.trim() !== '')
  )
}

function parsePage(value: Record<string, unknown>): StreamEvent | null {
  const { page, status, source, texts } = value
  if (typeof page !== 'number' || !Number.isSafeInteger(page) || page <= 0)
    return null

  switch (status) {
    case 'translated':
      if (source !== 'ja' && source !== 'en') return null
      if (!isTranslation(texts)) return null
      return { event: 'page', page, status, source, texts }
    case 'skipped':
      if (source === undefined) return { event: 'page', page, status }
      if (source !== 'ja' && source !== 'en' && source !== 'other') return null
      return { event: 'page', page, status, source }
    case 'failed':
      return { event: 'page', page, status }
    default:
      return null
  }
}

export function parseStreamEvent(raw: RawEvent): StreamEvent | null {
  let value: unknown
  try {
    value = JSON.parse(raw.data)
  } catch {
    return null
  }
  if (!isRecord(value)) return null
  if (raw.name === 'done' || raw.name === 'error') return { event: raw.name }
  return raw.name === 'page' ? parsePage(value) : null
}
