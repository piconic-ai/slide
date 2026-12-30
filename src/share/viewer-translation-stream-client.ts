import type { Lang } from '../site/i18n'
import type { StreamPage } from '../translations/stream-caps'
import {
  EMPTY_EVENTS,
  nextEvents,
  parseStreamEvent,
  type RawEvent,
  type StreamEvent,
} from '../translations/stream-events'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  STREAM_DEADLINE_MS,
  accept,
  detach,
  enqueue,
  finish,
  nextChunk,
  pendingPage,
  revisit,
  type Batch,
  type Entry,
  type Failure,
  type Rank,
} from './viewer-translation-stream'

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
  version?: string,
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
    version,
    pages: pages.map(({ page, sentences }) => ({ page, texts: sentences })),
  })
  const timer = setTimeout(abort, STREAM_DEADLINE_MS)
  try {
    // Keep the default mode so a no-referrer page sends its Origin on POST.
    const request = fetch(endpoint + '/stream', {
      method: 'POST',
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

// Only unsent subscriptions resolve to undefined to use the legacy endpoint.
type Answer = readonly string[] | null | undefined
type Subscription = {
  key: string
  complete: (answer: Answer) => void
  beforeSend?: () => boolean
  leave: () => void
}

function passesCheck(check: Subscription['beforeSend']) {
  try {
    return check?.() !== false
  } catch {
    // A broken check invalidates only its own subscription.
    return false
  }
}

export function createPageStream(
  endpoint: string,
  target: Lang,
  caps: ReceiveCaps,
  version?: string,
) {
  let entries: ReadonlyMap<string, Entry> = new Map()
  const active = new Map<number, { batch: Batch; stop: AbortController }>()
  const waiting = new Map<number, Subscription>()
  let sequence = 0
  let frame: number | undefined
  let disposed = false
  let mode: 'stream' | 'redirecting' | 'legacy' = 'stream'
  const listeners = new Set<(key: string) => void>()

  function onPending(notify: (key: string) => void) {
    const listener = (key: string) => notify(key)
    if (!disposed) listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function checkPass(checked: Set<number>, limit: number) {
    for (const [token, { key, beforeSend }] of [...waiting]) {
      if (checked.size >= limit) break
      if (checked.has(token) || !waiting.has(token)) continue
      if (entries.get(key)?.kind !== 'queued') continue
      checked.add(token)
      if (!passesCheck(beforeSend)) waiting.get(token)?.leave()
    }
  }

  function checkQueued(redirect: boolean) {
    const checked = new Set<number>()
    const limit = waiting.size + 100
    let start: number
    do {
      start = sequence
      checkPass(checked, limit)
      // A busy stream already has a paint scheduled for new demands.
      if (active.size && !redirect) break
    } while (sequence !== start && checked.size < limit)
    return checked
  }

  function checkedEntries(redirect = false) {
    const checked = checkQueued(redirect)
    const ready = new Map(entries)
    const deferred = new Map<string, Entry>()
    for (const [key, entry] of entries) {
      if (entry.kind !== 'queued') continue
      // A single unchecked subscriber can change the representative page.
      if (entry.subscribers.every(({ token }) => checked.has(token))) continue
      ready.delete(key)
      deferred.set(key, entry)
    }
    if (deferred.size) schedule()
    return { ready, deferred }
  }

  function notifyPending(key: string) {
    for (const notify of [...listeners]) {
      if (!listeners.has(notify)) continue
      try {
        notify(key)
      } catch {
        // One listener must not prevent other frames from joining the batch.
      }
    }
  }

  function answered(key: string) {
    const entry = entries.get(key)
    if (entry?.kind === 'translated') return entry.texts
    if (entry?.kind === 'skipped') return null
  }

  function settle() {
    for (const { key, complete } of waiting.values()) {
      const entry = entries.get(key)
      if (entry?.kind !== 'queued' && entry?.kind !== 'pending')
        complete(answered(key) ?? null)
    }
  }

  function schedule() {
    if (frame !== undefined || disposed || mode === 'legacy') return
    frame = requestAnimationFrame(() => {
      frame = undefined
      if (mode === 'redirecting') redirectQueued()
      else pump()
    })
  }

  function pump() {
    while (!disposed && mode === 'stream' && frame === undefined) {
      const { ready, deferred } = checkedEntries()
      const plan = nextChunk(
        ready,
        [...active.values()].map(({ batch }) => batch),
        caps,
        ++sequence,
        performance.now() + STREAM_DEADLINE_MS,
      )
      for (const [key, entry] of deferred) plan.entries.set(key, entry)
      entries = plan.entries
      settle()
      if (plan.kind === 'cancel') active.get(plan.id)?.stop.abort()
      if (plan.kind !== 'start') return
      const stop = new AbortController()
      active.set(plan.batch.id, { batch: plan.batch, stop })
      void run(plan.batch, plan.pages, stop.signal)
      for (const key of plan.batch.keys.values()) notifyPending(key)
    }
  }

  function redirectQueued() {
    const { ready, deferred } = checkedEntries(true)
    // Reentrant requests must still pass their checks while the queue drains.
    mode = deferred.size ? 'redirecting' : 'legacy'
    for (const [key, entry] of ready) {
      if (entry.kind !== 'queued') continue
      ready.delete(key)
      for (const { token } of entry.subscribers)
        waiting.get(token)?.complete(undefined)
    }
    entries = new Map([...ready, ...deferred])
  }

  async function run(
    batch: Batch,
    pages: readonly StreamPage[],
    signal: AbortSignal,
  ) {
    const failure = await readStream(
      endpoint,
      target,
      pages,
      signal,
      (event) => {
        entries = accept(entries, batch, event, target, performance.now())
        settle()
      },
      version,
    )
    if (disposed) return
    active.delete(batch.id)
    if (failure?.kind === 'http' && failure.status === 404) redirectQueued()
    const next = new Map(entries)
    for (const key of batch.keys.values()) {
      const entry = next.get(key)
      if (entry) next.set(key, finish(entry, batch, failure ?? undefined))
    }
    entries = next
    settle()
    pump()
  }

  function joinPending(
    key: string,
    page: number | undefined,
    rank: Rank,
    visit: number,
    signal?: AbortSignal,
  ) {
    const number = pendingPage(entries, key, page)
    if (number === undefined) return undefined
    // Pending entries already own their input. No sentences can be queued here.
    return request(key, [], number, rank, visit, signal)
  }

  // A title can join an existing page, but never starts a stream of its own.
  function request(
    key: string,
    sentences: readonly string[],
    page?: number,
    rank: Rank = 'near',
    visit = 0,
    signal?: AbortSignal,
    beforeSend?: () => boolean,
  ): Promise<Answer> | undefined {
    if (disposed || signal?.aborted) return Promise.resolve(null)
    const previous = entries.get(key)
    const entry = previous && revisit(previous, visit)
    if (!entry && mode === 'legacy') return undefined
    if (entry && entry.kind !== 'queued' && entry.kind !== 'pending')
      return Promise.resolve(answered(key) ?? null)

    const number =
      page ?? (entry?.kind === 'queued' ? entry.input.page : entry?.page)
    if (number === undefined) return undefined
    const token = ++sequence
    const demand = { page: number, rank, visit, token }
    const next = enqueue(entry, { page: number, sentences }, demand)
    entries = new Map(entries).set(key, next)
    let resolve!: (answer: Answer) => void
    const promise = new Promise<Answer>((done) => {
      resolve = done
    })
    const complete = (answer: Answer) => {
      signal?.removeEventListener('abort', leave)
      waiting.delete(token)
      resolve(answer)
    }
    const leave = () => {
      const remaining = detach(entries.get(key)!, token)
      const updated = new Map(entries)
      if (remaining) updated.set(key, remaining)
      else updated.delete(key)
      entries = updated
      complete(null)
      if (active.size === 2) schedule()
    }
    waiting.set(token, { key, complete, beforeSend, leave })
    signal?.addEventListener('abort', leave, { once: true })
    if (next.kind === 'queued') schedule()
    return promise
  }

  function dispose() {
    disposed = true
    listeners.clear()
    if (frame !== undefined) cancelAnimationFrame(frame)
    for (const { stop } of active.values()) stop.abort()
    active.clear()
    entries = new Map()
    settle()
  }

  return { answered, request, joinPending, onPending, dispose }
}
