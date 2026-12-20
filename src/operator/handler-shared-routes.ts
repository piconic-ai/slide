import type { Context, MiddlewareHandler } from 'hono'
import { createFactory } from 'hono/factory'
import type { OperatorEnv } from './operator-env'
import { OPERATOR_PAGE_POLICY, type OperatorResultMessage } from './pages'
import { operationsPage, type OperationsView } from './operations-pages'
import { operationsReaders } from './operations-routes'
import { readFrames } from './operator-frames'

export const { defineHandler } = createFactory<OperatorEnv>()

export const now = () => Math.floor(Date.now() / 1000)

export const hideMessage = {
  applied: 'hidden',
  unchanged: 'unchanged',
  invalid_reason: 'invalid_reason',
  // The email came from a verified token, so this is not the operator's to fix.
  invalid_operator: 'not_found',
  not_found: 'not_found',
} as const

export const done = (result: OperatorResultMessage) => `/?result=${result}`
// A request that changes anything must say it comes from this origin,
// whatever its content type and whatever else it claims about itself.
export const sameOrigin: MiddlewareHandler<OperatorEnv> = async (c, next) => {
  if (c.req.header('Origin') !== c.get('config').origin)
    return c.text('Forbidden', 403)
  await next()
}

type FrameViews = Awaited<
  ReturnType<typeof readFrames<typeof operationsReaders>>
>

/** `change` replaces the views of some frames, given what each reader read. */
export async function renderOperationsPage(
  c: Context<OperatorEnv>,
  change: (frames: FrameViews) => Partial<OperationsView> = () => ({}),
  status: 200 | 400 = 200,
) {
  const frames = await readFrames(operationsReaders, c.env)
  return c.html(
    operationsPage({
      operator: c.get('operator'),
      ...frames,
      ...change(frames),
    }),
    status,
    { 'Content-Security-Policy': OPERATOR_PAGE_POLICY },
  )
}
