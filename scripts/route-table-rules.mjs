// The rules of the route table: which HTTP route each file under src/routes/
// answers, and how the table is ordered and written. All pure; the command that
// reads src/routes/ and writes the file is scripts/route-table.mjs.
//
// The path of a file is the route. `mutes/[handle]/release.post.ts` answers
// `POST /mutes/:handle/release`; `mutes/index.post.ts` answers `POST /mutes`.
// Leading underscores are literal in directories and reserve file stems for helpers and middleware.
// A leading well-known segment represents /.well-known to keep files visible.
//
// `[name]` is `:name`, `index` is the directory itself, `[...rest]` is a
// trailing `*`. A `_middleware.ts` runs before the routes of its directory
// and below it. A route file may also export `early = true` (answers before
// the maintenance gate and the rate limit; the table reads the exported
// value, which must be `true`),
// `constraints` (a regular expression per parameter; `RouteKey` is
// unchanged) and `onError` (handles that route's errors only). A first
// directory `@operator`, `@content` or `@home` makes the file a route of that
// app (the operator host, a deployment's content origin, the anonymous home
// entrypoint); only the main app's routes are in `RouteKey`.

export const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'all']

const ROUTE_FILE = new RegExp(`^(.+)\\.(${METHODS.join('|')})\\.tsx?$`)
const SEGMENT =
  /^(?:_*[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*|\[[a-z][A-Za-z0-9]*\])$/

function appPath(path) {
  const [dir, ...rest] = path.split('/')
  if (!dir.startsWith('@') || !rest.length) return { app: 'main', path }
  if (dir !== '@operator' && dir !== '@content' && dir !== '@home')
    return new Error(`${path}: unknown app "${dir}"`)
  return { app: dir.slice(1), path: rest.join('/') }
}

/**
 * What a file under src/routes/ is, from its path below that directory:
 * a route (`{ app, method, path }`), a file that is not a handler (`null`: a test,
 * a helper whose name starts with `test-` or `_`), or a mistake (`Error`).
 */
export function fileRoute(path) {
  const target = appPath(path)
  if (target instanceof Error) return target
  const name = target.path.split('/').at(-1)
  if (/\.test\.tsx?$/.test(name) || /^(test-|_)/.test(name)) return null
  const match = ROUTE_FILE.exec(target.path)
  if (!match)
    return new Error(
      `${path}: a route file is named <path>.<${METHODS.join('|')}>.ts`,
    )
  const [, stem, method] = match
  const segments = stem.split('/')
  const last = segments.pop()
  const wildcard = last === '[...rest]'
  if (!wildcard && last !== 'index') segments.push(last)
  const bad = segments.find((segment) => !SEGMENT.test(segment))
  if (bad !== undefined)
    return new Error(
      `${path}: "${bad}" is not a path segment (lowercase words, or [name] for a parameter)`,
    )
  if (segments[0] === 'well-known') segments[0] = '.well-known'
  if (wildcard && !segments.length)
    return { app: target.app, method: method.toUpperCase(), path: '*' }
  if (wildcard) segments.push('*')
  const route = {
    app: target.app,
    method: method.toUpperCase(),
    path: '/' + segments.map((s) => s.replace(/^\[(.+)\]$/, ':$1')).join('/'),
  }
  return route
}

export function exportsConstraints(text) {
  return exportsName(text, 'constraints')
}

export function exportsEarly(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, ' ')
  // `early = false` is not early: only the literal true counts.
  if (/\bexport\s+const\s+early\b/.test(code))
    return /\bexport\s+const\s+early\s*(?::[^=]+)?=\s*true\b/.test(code)
  return exportsName(text, 'early')
}

export function exportsOnError(text) {
  return exportsName(text, 'onError')
}

function exportsName(text, name) {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, ' ')
  for (const [, id] of code.matchAll(
    /\bexport\s+(?:const|(?:async\s+)?function)\s+([\w$]+)/g,
  ))
    if (id === name) return true
  for (const [, names] of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    if (
      names
        .split(',')
        .some((item) => item.trim().replace(/^[\w$]+\s+as\s+/, '') === name)
    )
      return true
  }
  return false
}

function segmentRank(segment) {
  if (segment === '*') return 2
  return segment.startsWith(':') ? 1 : 0
}

/** Static segments before parameters before wildcards, then by method. */
export function compareRoutes(a, b) {
  if (a.path !== b.path && (a.path === '*' || b.path === '*'))
    return a.path === '*' ? 1 : -1
  const left = a.path.split('/').slice(1).filter(Boolean)
  const right = b.path.split('/').slice(1).filter(Boolean)
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const [x, y] = [left[i], right[i]]
    const rank = segmentRank(x) - segmentRank(y)
    if (rank) return rank
    // The name of a parameter does not tell requests apart.
    if (!x.startsWith(':') && x !== y) return x < y ? -1 : 1
  }
  if (left.length !== right.length) return left.length - right.length
  return (
    METHODS.indexOf(a.method.toLowerCase()) -
    METHODS.indexOf(b.method.toLowerCase())
  )
}

/**
 * Whether a directory middleware (`/a/:id/*`) can answer a request that the
 * route (`/a/new`) answers: its segments are a prefix of the route's, where a
 * parameter on either side may stand for the other.
 */
function covers(middlewarePath, routePath) {
  const base = middlewarePath.replace(/\/\*$/, '').split('/').filter(Boolean)
  const segments = routePath.split('/').filter(Boolean)
  const loose = (segment) => segment.startsWith(':') || segment === '*'
  // A trailing wildcard of the route answers every path below it.
  const star = segments.indexOf('*')
  return base.every((s, i) => {
    if (star !== -1 && i >= star) return true
    if (i >= segments.length) return false
    return s === segments[i] || loose(s) || loose(segments[i])
  })
}

const appOf = (row) => row.app ?? 'main'

/** Rows grouped by app, in the order the apps first appear, each sorted. */
export function sortByApp(rows, compare) {
  return [...Map.groupBy(rows, appOf).values()].flatMap((group) =>
    group.sort(compare),
  )
}

function checkEarly(routes, middlewares) {
  for (const route of routes) {
    if (!route.early) continue
    // A directory middleware at /a/* also answers /a itself.
    const middleware = middlewares.find(
      (m) => appOf(m) === appOf(route) && covers(m.path, route.path),
    )
    if (middleware)
      throw new Error(
        `${route.module} is early and would skip directory middleware ${middleware.module}`,
      )
  }
}

/**
 * The source of src/app/route-table.gen.ts. `routes` are
 * `{ app, method, path, module }`, where `module` is the import path of the
 * handler file, without its extension.
 */
export function renderTable(routes, middlewares = []) {
  checkEarly(routes, middlewares)
  const sorted = sortByApp(routes, compareRoutes)
  const keys = sorted.map((r) => `${r.method} ${r.path}`)
  // Routes that differ only in the name of a parameter match the same requests.
  const shape = (key) => key.replace(/:[^/]+/g, ':')
  const shapes = keys.map((key, i) => `${appOf(sorted[i])} ${shape(key)}`)
  const again = shapes.findIndex((value, i) => shapes.indexOf(value) !== i)
  if (again !== -1) {
    const first = shapes.indexOf(shapes[again])
    throw new Error(
      keys[again] === keys[first]
        ? `${keys[again]} is defined twice`
        : `${keys[again]} and ${keys[first]} match the same requests`,
    )
  }
  const ordered = sortByApp(
    middlewares,
    (a, b) =>
      a.path.split('/').length - b.path.split('/').length ||
      a.path.localeCompare(b.path),
  )
  const middlewareRows = ordered.map(
    (m, i) => `  { app: '${appOf(m)}', path: '${m.path}', handler: m${i} },`,
  )
  const imports = sorted.flatMap((r, i) => {
    const lines = [`import r${i} from '${r.module}'`]
    if (r.constraints)
      lines.push(`import { constraints as c${i} } from '${r.module}'`)
    if (r.early) lines.push(`import { early as e${i} } from '${r.module}'`)
    if (r.onError)
      lines.push(`import { onError as error${i} } from '${r.module}'`)
    return lines
  })
  const mainKeys = keys.filter((_, i) => appOf(sorted[i]) === 'main')
  const union = mainKeys.length
    ? mainKeys.map((key) => `  | '${key}'`).join('\n')
    : '  never'
  const rows = sorted.map(
    (r, i) =>
      `  { app: '${appOf(r)}', method: '${r.method}', path: '${r.path}', handler: r${i}, constraints: ${r.constraints ? `c${i}` : 'null'}, early: ${r.early ? `e${i}` : 'false'}, onError: ${r.onError ? `error${i}` : 'null'} },`,
  )
  return [
    '// Generated by scripts/route-table.mjs from the files under src/routes/.',
    '// Do not edit by hand: change a file there and run',
    '// `node scripts/route-table.mjs`.',
    ...imports,
    ...ordered.map((m, i) => `import m${i} from '${m.module}'`),
    '',
    'export type RouteKey =',
    union,
    '',
    middlewareRows.length
      ? [
          'export const fileMiddlewares = [',
          ...middlewareRows,
          '] as const',
        ].join('\n')
      : 'export const fileMiddlewares = [] as const',
    '',
    'export const fileRoutes = [',
    ...rows,
    '] as const',
    '',
  ].join('\n')
}

export function middlewareOf(path) {
  const target = appPath(path)
  if (target instanceof Error) return target
  const segments = target.path.split('/')
  if (!/^_middleware\.tsx?$/.test(segments.pop())) return null
  for (const segment of segments) {
    if (!SEGMENT.test(segment))
      return new Error(
        `${path}: "${segment}" is not a path segment (expected ${SEGMENT})`,
      )
  }
  if (segments[0] === 'well-known') segments[0] = '.well-known'
  return {
    app: target.app,
    path:
      '/' +
      [...segments.map((s) => s.replace(/^\[(.+)\]$/, ':$1')), '*'].join('/'),
  }
}

export function duplicateMiddlewareErrors(paths) {
  const seen = new Set()
  const errors = []
  for (const path of paths) {
    const dir = path.split('/').slice(0, -1).join('/') || '.'
    if (seen.has(dir)) errors.push(`${dir} has two middleware files`)
    seen.add(dir)
  }
  return errors
}
