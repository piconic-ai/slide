import type { Context } from 'hono'

/** Has the Worker do something once the reader has the page. */
export type Later = (work: () => Promise<unknown>) => void

const laters = new WeakMap<Context, Later>()

/**
 * What a page has done after it. The parts of one page get the same, so that what they
 * ask for can be counted together. Without the context of a Worker, as in most tests, it
 * is left undone.
 */
export function afterAnswer(c: Context): Later {
  const known = laters.get(c)
  if (known) return known
  const later: Later = (work) => {
    let context
    try {
      context = c.executionCtx
    } catch {
      // Hono throws where a request came without one.
      return
    }
    context.waitUntil(work())
  }
  laters.set(c, later)
  return later
}
