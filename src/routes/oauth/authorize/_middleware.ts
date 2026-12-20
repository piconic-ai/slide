import { withinLimit } from '../../../site/rate-limit-middleware'
import { RETRY_AFTER_SECONDS } from '../../../site/rate-limit-policy'

/**
 * Both pages read D1 for whoever asks, signed in or not, so they count
 * against the per-IP budget of sign-in before they do.
 */
export default (async (c, next) => {
  if (await withinLimit(c.env, 'auth', c.req.raw)) return next()
  return c.text('Too many requests; retry later', 429, {
    'Retry-After': String(RETRY_AFTER_SECONDS),
    'Cache-Control': 'no-store',
  })
}) satisfies import('hono').MiddlewareHandler<{ Bindings: Env }>
