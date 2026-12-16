import { encodeEvent, type StreamEvent } from './stream-events'
import { eventOf, type PageOutcome } from './translate-pages'

type Outcomes = AsyncIterable<PageOutcome>

export async function withDeadline<T>(
  work: Promise<T>,
  remainingMs: number,
): Promise<{ kind: 'done'; value: T } | { kind: 'late' }> {
  if (remainingMs <= 0) {
    work.catch(() => {})
    return { kind: 'late' }
  }

  // The race keeps observing work even if the timer wins.
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work.then((value) => ({ kind: 'done' as const, value })),
      new Promise<{ kind: 'late' }>((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'late' }), remainingMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export function eventStream(
  outcomes: Outcomes | ((stopped: () => boolean) => Outcomes),
  { signal, remainingMs }: { signal: AbortSignal; remainingMs: number },
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let iterator: AsyncIterator<PageOutcome>
  let controller: ReadableStreamDefaultController<Uint8Array>

  function send(event: StreamEvent) {
    controller.enqueue(encoder.encode(encodeEvent(event)))
  }

  function finish(reason: 'done' | 'error' | 'abort' | 'cancel') {
    if (closed) return
    closed = true
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    if (reason !== 'done') void iterator?.return?.().catch(() => {})
    if (reason === 'done' || reason === 'error') send({ event: reason })
    if (reason !== 'cancel') controller.close()
  }

  const abort = () => finish('abort')
  const fail = () => finish('error')
  return new ReadableStream<Uint8Array>({
    start(output) {
      controller = output
      if (signal.aborted) return abort()
      if (remainingMs <= 0) return fail()
      const source =
        typeof outcomes === 'function' ? outcomes(() => closed) : outcomes
      iterator = source[Symbol.asyncIterator]()
      signal.addEventListener('abort', abort)
      timer = setTimeout(fail, remainingMs)
    },
    async pull() {
      if (closed) return
      try {
        const result = await iterator.next()
        if (closed) return
        if (result.done) return finish('done')
        send(eventOf(result.value))
      } catch {
        fail()
      }
    },
    cancel() {
      finish('cancel')
    },
  })
}
