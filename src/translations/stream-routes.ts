import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { defineHandler } from '../app/handler-routes'
import { parseTranslationLimits } from './limits'
import { TRANSLATION_VERSION } from './prompt'
import { maxBodyBytes } from './receive-caps'
import {
  batchPorts,
  jsonOnly,
  ownOrigin,
  publicDeck,
  readJsonWithin,
} from './routes'
import { parseStreamFlag, streamEnabledFor } from './stream-flag'
import { parseStreamRequest } from './stream-request'
import { eventStream, withDeadline } from './stream-response'
import { translateBatch } from './translate-batch'

// The 64 fixed bytes in maxBodyBytes cover one {target,texts} envelope.
// Five {page,texts} objects need extra room even with the same text limits.
const STREAM_BODY_OVERHEAD_BYTES = 512

export const STREAM_DEADLINE_MS = 30_000

export function streamOutcomes(
  outcomes: Parameters<typeof eventStream>[0],
  c: Context<{ Bindings: Env }>,
  deadline = Date.now() + STREAM_DEADLINE_MS,
): Response {
  c.header('Content-Type', 'text/event-stream')
  return c.body(
    eventStream(outcomes, {
      signal: c.req.raw.signal,
      remainingMs: deadline - Date.now(),
    }),
  )
}

export const translationStreamRoutes = new Hono<{ Bindings: Env }>()

translationStreamRoutes.post(
  '/:handle/:slug/stream',
  defineHandler({ param: z.object({ handle: z.string(), slug: z.string() }) })(
    ownOrigin,
    jsonOnly,
    async (c, { param }) => {
      const deadline = Date.now() + STREAM_DEADLINE_MS
      const { handle, slug } = param
      const flag: string = c.env.TRANSLATION_STREAM
      if (!streamEnabledFor(parseStreamFlag(flag), handle, slug))
        return c.json({ error: 'Not found' }, 404)

      const refused = () =>
        c.json({ error: 'Translation is not available for this slide' }, 403)
      const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
      if (limits.kind === 'off') return refused()

      const unavailable = () => {
        console.error('Translation failed')
        return c.json({ error: 'Translation is not available right now' }, 503)
      }
      const body = await withDeadline(
        readJsonWithin(
          c.req.raw,
          maxBodyBytes(limits.caps) + STREAM_BODY_OVERHEAD_BYTES,
        ),
        deadline - Date.now(),
      )
      if (body.kind === 'late') return unavailable()
      const json = body.value
      const request =
        json.kind === 'ok' ? parseStreamRequest(json.body, limits.caps) : json
      if (request.kind === 'malformed')
        return c.json({ error: 'Invalid translation request' }, 400)
      if (request.kind === 'too-large')
        return c.json({ error: 'Translation request exceeds limits' }, 413)

      try {
        const lookup = await withDeadline(
          publicDeck(c.env.DB, { handle, slug }),
          deadline - Date.now(),
        )
        if (lookup.kind === 'late') return unavailable()
        const shared = lookup.value
        if (!shared?.translationAllowed) return refused()
        const ports = batchPorts(
          c.env,
          limits,
          shared.ownerUserId,
          shared.deckId,
        )
        return streamOutcomes(
          (stopped) =>
            translateBatch(ports, {
              pages: request.pages,
              target: request.target,
              version: TRANSLATION_VERSION,
              stopped,
            }),
          c,
          deadline,
        )
      } catch {
        return unavailable()
      }
    },
  ),
)
