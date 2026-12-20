import { Hono, type ErrorHandler, type MiddlewareHandler } from 'hono'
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

type AppEnv = { Bindings: Env }
type Handler = MiddlewareHandler<AppEnv>
type Table = {
  fileRoutes: readonly {
    method: string
    path: string
    handler: Handler
    constraints: Record<string, string> | null
    early: boolean
    onError: ErrorHandler<AppEnv> | null
  }[]
  fileMiddlewares: readonly {
    path: string
    handler: Handler | readonly Handler[]
  }[]
}

// Read the generated bindings lazily: MCP routes also use fileRoutesApp.
// Each file has its own path, validators and variables.
const defaultTable: Table = {
  get fileRoutes() {
    return fileRoutes as unknown as Table['fileRoutes']
  },
  get fileMiddlewares() {
    return fileMiddlewares as unknown as Table['fileMiddlewares']
  },
}

function register(
  app: Hono<AppEnv>,
  table: Table,
  phase: 'early' | 'main' | 'all',
  mapPath: (path: string) => string | null,
) {
  const middlewares = phase === 'early' ? [] : table.fileMiddlewares
  for (const middleware of middlewares) {
    const path = mapPath(middleware.path)
    if (path !== null) app.use(path, ...[middleware.handler].flat())
  }
  for (const route of table.fileRoutes) {
    if (phase !== 'all' && route.early !== (phase === 'early')) continue
    const path = mapPath(route.path)
    if (path === null) continue
    const { method, handler, constraints, onError } = route
    const target = onError ? new Hono<AppEnv>() : app
    target.on(method, constrainedPath(path, constraints), handler)
    if (onError) app.route('/', target.onError(onError))
  }
}

export function mountFileRoutes(
  app: Hono<AppEnv>,
  phase: 'early' | 'main',
  table = defaultTable,
) {
  register(app, table, phase, (path) => path)
}

const apps = new WeakMap<Table, Map<string, Hono<AppEnv>>>()

export function fileRoutesApp(
  prefix: string,
  table = defaultTable,
): Hono<AppEnv> {
  let cache = apps.get(table)
  if (!cache) {
    cache = new Map()
    apps.set(table, cache)
  }
  const cached = cache.get(prefix)
  if (cached) return cached
  const app = new Hono<AppEnv>()
  register(app, table, 'all', (path) =>
    path === prefix || path.startsWith(prefix + '/')
      ? path.slice(prefix.length) || '/'
      : null,
  )
  cache.set(prefix, app)
  return app
}
