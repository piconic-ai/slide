export default (async (c, next) => {
  c.header('Cache-Control', 'no-store')
  await next()
}) satisfies import('hono').MiddlewareHandler<{ Bindings: Env }>
