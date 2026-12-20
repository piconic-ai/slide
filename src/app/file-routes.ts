import type { Hono, MiddlewareHandler } from 'hono'
import { fileMiddlewares, fileRoutes } from './route-table.gen'

function constrainedPath(
  path: string,
  constraints: Record<string, string> | null,
) {
  if (!constraints) return path
  return path.replace(/:([^/]+)/g, (param, name: string) =>
    Object.hasOwn(constraints, name) ? `${param}{${constraints[name]}}` : param,
  )
}

/**
 * Registers every route that is defined by a file under src/routes/, in the
 * order of the generated table (scripts/route-table.mjs). Mount it where the
 * routes it replaces were mounted: Hono answers with the first match.
 */
export function mountFileRoutes(
  app: Hono<{ Bindings: Env }>,
  phase: 'early' | 'main',
) {
  type Handler = MiddlewareHandler<{ Bindings: Env }>
  // A directory's middleware is typed with the variables it sets (editor,
  // admin, ...); the app only has to call it, as for the route handlers.
  const middlewares = fileMiddlewares as unknown as readonly {
    path: string
    handler: Handler | readonly Handler[]
  }[]
  if (phase === 'main') {
    for (const { path, handler } of middlewares)
      app.use(path, ...[handler].flat())
  }
  for (const { method, path, handler, constraints, early } of fileRoutes) {
    if (early !== (phase === 'early')) continue
    // Each handler is typed by its own path, validators and variables, and
    // they differ from file to file. The app only has to call it.
    app.on(
      method,
      constrainedPath(path, constraints),
      handler as unknown as Handler,
    )
  }
}
