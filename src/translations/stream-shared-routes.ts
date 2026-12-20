import type { Context } from 'hono'
import { eventStream } from './stream-response'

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
