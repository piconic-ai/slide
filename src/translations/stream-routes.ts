import { Hono, type Context } from 'hono'
import { parseTranslationLimits } from './limits'
import { TRANSLATION_VERSION } from './prompt'
import { maxBodyBytes } from './receive-caps'
import {
  jsonOnly,
  ownOrigin,
  publicDeck,
  readJsonWithin,
  translationPorts,
} from './routes'
import { encodeEvent, type StreamEvent } from './stream-events'
import { parseStreamFlag, streamEnabledFor } from './stream-flag'
import { parseStreamRequest } from './stream-request'
import { eventOf, translatePages, type PageOutcome } from './translate-pages'

// The 64 fixed bytes in maxBodyBytes cover one {target,texts} envelope.
// Five {page,texts} objects need extra room even with the same text limits.
const STREAM_BODY_OVERHEAD_BYTES = 512

export const STREAM_DEADLINE_MS = 30_000

type Outcomes = AsyncIterable<PageOutcome>

export function streamOutcomes(
  outcomes: Outcomes | ((stopped: () => boolean) => Outcomes),
  c: Context<{ Bindings: Env }>,
  deadline: number | Promise<void> = Date.now() + STREAM_DEADLINE_MS,
): Response {
  const encoder = new TextEncoder()
  const signal = c.req.raw.signal
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = () => typeof deadline === 'number' && Date.now() >= deadline
  const stopped = () => closed || expired()
  const source = typeof outcomes === 'function' ? outcomes(stopped) : outcomes
  const iterator = source[Symbol.asyncIterator]()
  let controller: ReadableStreamDefaultController<Uint8Array>

  function send(event: StreamEvent) {
    controller.enqueue(encoder.encode(encodeEvent(event)))
  }

  function finish(reason: 'done' | 'error' | 'abort' | 'cancel') {
    if (closed) return
    closed = true
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    if (reason === 'done' || reason === 'error') send({ event: reason })
    if (reason !== 'cancel') controller.close()
  }

  const abort = () => finish('abort')
  const fail = () => finish('error')
  const stream = new ReadableStream<Uint8Array>({
    start(output) {
      controller = output
      if (signal.aborted) return abort()
      signal.addEventListener('abort', abort)
      if (typeof deadline !== 'number') {
        void deadline.then(fail)
      } else if (expired()) {
        fail()
      } else {
        timer = setTimeout(fail, deadline - Date.now())
      }
    },
    async pull() {
      // Let a deadline resolved by the reader take effect before advancing.
      await Promise.resolve()
      if (stopped()) return fail()
      try {
        const result = await iterator.next()
        if (stopped()) return fail()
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
  c.header('Content-Type', 'text/event-stream')
  return c.body(stream)
}

export const translationStreamRoutes = new Hono<{ Bindings: Env }>()

translationStreamRoutes.post(
  '/:handle/:slug/stream',
  ownOrigin,
  jsonOnly,
  async (c) => {
    const deadline = Date.now() + STREAM_DEADLINE_MS
    const { handle, slug } = c.req.param()
    const flag: string = c.env.TRANSLATION_STREAM
    if (!streamEnabledFor(parseStreamFlag(flag), handle, slug))
      return c.json({ error: 'Not found' }, 404)

    const refused = () =>
      c.json({ error: 'Translation is not available for this slide' }, 403)
    const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
    if (limits.kind === 'off') return refused()

    const json = await readJsonWithin(
      c.req.raw,
      maxBodyBytes(limits.caps) + STREAM_BODY_OVERHEAD_BYTES,
    )
    const request =
      json.kind === 'ok' ? parseStreamRequest(json.body, limits.caps) : json
    if (request.kind === 'malformed')
      return c.json({ error: 'Invalid translation request' }, 400)
    if (request.kind === 'too-large')
      return c.json({ error: 'Translation request exceeds limits' }, 413)

    try {
      const shared = await publicDeck(c.env.DB, { handle, slug })
      if (!shared?.translationAllowed) return refused()
      const ports = translationPorts(c.env, limits, shared.ownerUserId)
      return streamOutcomes(
        (stopped) =>
          translatePages(ports, {
            pages: request.pages,
            target: request.target,
            version: TRANSLATION_VERSION,
            stopped,
          }),
        c,
        deadline,
      )
    } catch {
      console.error('Translation failed')
      return c.json({ error: 'Translation is not available right now' }, 503)
    }
  },
)
