import type { Hono } from 'hono'
import { fileRoutes } from './route-table.gen'

/**
 * Registers every route that is defined by a file under src/routes/, in the
 * order of the generated table (scripts/route-table.mjs). Mount it where the
 * routes it replaces were mounted: Hono answers with the first match.
 */
export function mountFileRoutes(app: Hono<{ Bindings: Env }>) {
  for (const { method, path, handler } of fileRoutes)
    app.on(method, path, handler)
}
