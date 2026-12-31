import type { Context } from 'hono'

/** Has the Worker do something once the reader has the page. */
export type Later = (work: () => Promise<unknown>) => void

/** Without the context of a Worker, as in most tests, it is left undone. */
export const afterAnswer =
  (c: Context): Later =>
  (work) => {
    let context
    try {
      context = c.executionCtx
    } catch {
      // Hono throws where a request came without one.
      return
    }
    context.waitUntil(work())
  }
