export default (async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
}) satisfies import('hono').MiddlewareHandler<{ Bindings: Env }>
