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

/** Writes each outcome as it arrives, then done, or error if the source throws. */
export function streamOutcomes(
  outcomes: AsyncIterable<PageOutcome>,
  c: Context<{ Bindings: Env }>,
): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) =>
        controller.enqueue(encoder.encode(encodeEvent(event)))
      try {
        for await (const outcome of outcomes) send(eventOf(outcome))
        send({ event: 'done' })
      } catch {
        send({ event: 'error' })
      } finally {
        controller.close()
      }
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
      const outcomes = translatePages(ports, {
        pages: request.pages,
        target: request.target,
        version: TRANSLATION_VERSION,
        stopped: () => false,
      })
      return streamOutcomes(outcomes, c)
    } catch {
      console.error('Translation failed')
      return c.json({ error: 'Translation is not available right now' }, 503)
    }
  },
)
