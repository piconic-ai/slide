import type { Lang } from '../site/i18n'
import type { StreamPage } from '../translations/stream-caps'
import {
  EMPTY_EVENTS,
  nextEvents,
  parseStreamEvent,
  type RawEvent,
  type StreamEvent,
} from '../translations/stream-events'
import { STREAM_DEADLINE_MS, type Failure } from './viewer-translation-stream'

type Receive = (event: Extract<StreamEvent, { event: 'page' }>) => void

function deliver(
  events: readonly RawEvent[],
  signal: AbortSignal,
  receive: Receive,
) {
  for (const raw of events) {
    if (signal.aborted) break
    const event = parseStreamEvent(raw)
    if (event?.event === 'page') receive(event)
    if (event?.event === 'done') return null
    if (event?.event === 'error') return { kind: 'incomplete' } as const
  }
}

async function readEvents(
  response: Response,
  signal: AbortSignal,
  receive: Receive,
): Promise<Failure | null> {
  if (!response.ok) return { kind: 'http', status: response.status }
  const mime = response.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase()
  if (!response.body || mime !== 'text/event-stream') return { kind: 'network' }
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let state = EMPTY_EVENTS
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel)
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      const result = nextEvents(state, decoder.decode(value, { stream: true }))
      state = result.state
      const end = deliver(result.events, signal, receive)
      if (end !== undefined) return end
    }
    return { kind: 'incomplete' }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

// The caller finishes only unanswered entries, even after a clean done event.
export async function readStream(
  endpoint: string,
  target: Lang,
  pages: readonly StreamPage[],
  stop: AbortSignal,
  receive: Receive,
): Promise<Failure | null> {
  if (stop.aborted) return { kind: 'aborted' }
  const controller = new AbortController()
  const { signal } = controller
  const abort = () => controller.abort()
  stop.addEventListener('abort', abort)
  const stopped = new Promise<Failure>((resolve) => {
    signal.addEventListener('abort', () =>
      resolve({ kind: stop.aborted ? 'aborted' : 'timeout' }),
    )
  })
  const body = JSON.stringify({
    target,
    pages: pages.map(({ page, sentences }) => ({ page, texts: sentences })),
  })
  const timer = setTimeout(abort, STREAM_DEADLINE_MS)
  try {
    const request = fetch(endpoint + '/stream', {
      method: 'POST',
      mode: 'same-origin',
      signal,
      body,
      headers: { 'Content-Type': 'application/json' },
    }).then((response) => readEvents(response, signal, receive))
    return await Promise.race([request, stopped])
  } catch {
    return { kind: 'network' }
  } finally {
    clearTimeout(timer)
    stop.removeEventListener('abort', abort)
    abort()
  }
}
