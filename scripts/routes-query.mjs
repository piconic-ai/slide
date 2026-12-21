// The questions `node scripts/routes.mjs` answers about the routes, as pure
// functions over lists of routes and of source files. The command that reads
// src/routes/ and the sources is scripts/routes.mjs.
//
// A route is `{ app, method, path, file }`. The rules that turn a file into a
// route are in scripts/route-table-rules.mjs.

const ENCLOSING =
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s+(\w+)|const\s+(\w+)\s*(?::[^=]*)?=|class\s+(\w+))/

/** `POST /mutes/:handle/release` or `/mutes/new` as `{ method | null, path }`. */
export function parseRoute(text) {
  const withMethod = /^([A-Za-z]+)\s+(\/.*|\*)$/.exec(text)
  if (withMethod)
    return { method: withMethod[1].toUpperCase(), path: withMethod[2] }
  if (text.startsWith('/') || text === '*') return { method: null, path: text }
  throw new Error(`not a route: '${text}' (write 'POST /path' or '/path')`)
}

/** One line for a route; a route of another app is marked with its app. */
export function rowText(route) {
  const app = route.app === 'main' ? '' : `  @${route.app}`
  return `${route.method.padEnd(6)} ${route.path.padEnd(44)} ${route.file}${app}`
}

/** Routes whose method, path or file contain every word, ignoring case. */
export function matching(routes, words) {
  return routes.filter((route) => {
    const line = `${route.method} ${route.path} ${route.file}`.toLowerCase()
    return words.every((word) => line.includes(word.toLowerCase()))
  })
}

/** Routes answering the path, and the method when one is given. */
export function exactly(routes, { method, path }) {
  return routes.filter(
    (route) =>
      route.path === path && (method === null || route.method === method),
  )
}

function mountOf(route) {
  if (route.app !== 'main') return `@${route.app}`
  return '/' + (route.path.split('/')[1] ?? '')
}

/** The directory that holds every file, as the longest shared parent. */
function commonDirectory(files) {
  const [first, ...rest] = files.map((file) => file.split('/').slice(0, -1))
  const shared = first.filter((segment, i) =>
    rest.every((segments) => segments[i] === segment),
  )
  let length = 0
  while (length < shared.length && shared[length] === first[length]) length++
  return shared.slice(0, length).join('/') + '/'
}

/** One line per first path segment (or app): how many routes, and where. */
export function summary(routes) {
  const mounts = new Map()
  for (const route of routes) {
    const mount = mountOf(route)
    mounts.set(mount, [...(mounts.get(mount) ?? []), route.file])
  }
  const lines = [...mounts]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(
      ([mount, files]) =>
        `${mount.padEnd(26)} ${String(files.length).padStart(3)}  ${commonDirectory(files)}`,
    )
  return [
    ...lines,
    '',
    `${routes.length} routes, all files. Narrow with: node scripts/routes.mjs <word>`,
  ].join('\n')
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A segment of a path as a pattern: a parameter or `*` as written, any other may be `${...}`. */
function segmentPattern(segment) {
  if (segment === '' || segment.startsWith(':') || segment === '*')
    return escape(segment)
  return `(?:${escape(segment)}|\\$\\{[^}]*\\})`
}

/**
 * What a source writes when it refers to the route: a `routeOf('<key>'` call
 * (a static segment of the key may be a `${...}` that the type narrows), and
 * the path written out in a string (a parameter matches `${...}` or any
 * segment) after a quote, a `${...}` or a host. The root and the catch-all are
 * too common to look for as strings.
 */
export function usePatterns({ method, path }) {
  const key = `${method === null ? '[A-Z]+' : escape(method)} ${path.split('/').map(segmentPattern).join('/')}`
  const call = new RegExp(`routeOf\\(\\s*['"\`]${key}['"\`]`)
  if (path === '/' || path === '*') return { call, written: null }
  const segments = path.split('/').map((segment) => {
    if (segment.startsWith(':')) return '(?:\\$\\{[^}]*\\}|[^/\'"`?#\\s()<>]+)'
    if (segment === '*') return '[^\'"`\\n]*'
    return escape(segment)
  })
  return {
    call,
    written: new RegExp(
      `(?:['"\`}]|://[\\w.-]+(?::\\d+)?)${segments.join('/')}(['"\`?#]|$)`,
    ),
  }
}

/** The top-level function, component, class or constant a line sits in. */
export function enclosing(lines, index) {
  for (let i = index; i >= 0; i--) {
    const match = ENCLOSING.exec(lines[i] ?? '')
    if (match) return match[1] ?? match[2] ?? match[3]
    if (/^export\s+default\b/.test(lines[i] ?? '')) return 'default'
  }
  return null
}

const isTest = (file) => /\.(?:test|spec)\./.test(file)

/**
 * The lines (from 0) where the pattern matches, a match possibly spanning
 * lines, except where the written path (`match[1]` ends it) is in `skip`.
 */
function lineIndexes(text, pattern, skip) {
  const indexes = new Set()
  for (const match of text.matchAll(new RegExp(pattern.source, 'g'))) {
    const tail = match[1] ?? ''
    const written = match[0].replace(/^(?:['"`}]|:\/\/[\w.-]+(?::\d+)?)/, '')
    if (skip.has(written.slice(0, written.length - tail.length))) continue
    indexes.add(text.slice(0, match.index).split('\n').length - 1)
  }
  return [...indexes]
}

/**
 * Where the sources (`{ path, text }`) refer to the route: `routeOf` calls and
 * paths written out, outside tests, and the test files that do either. A path
 * written out that is another route's own (`/help/bot` beside `/help/:aim`)
 * is not a use of this one; `others` are the routes to tell it from.
 */
export function findUses(sources, route, others = []) {
  const { call, written } = usePatterns(route)
  const shadows = new Set(
    others
      .filter((other) => other.path !== route.path && !/[:*]/.test(other.path))
      .map((other) => other.path),
  )
  const found = { calls: [], paths: [], tests: new Set() }
  for (const { path: file, text } of sources) {
    const lines = text.split('\n')
    for (const [pattern, into, skip] of [
      [call, found.calls, new Set()],
      [written, found.paths, shadows],
    ]) {
      if (pattern === null) continue
      for (const index of lineIndexes(text, pattern, skip)) {
        if (isTest(file)) found.tests.add(file)
        else
          into.push({
            file,
            line: index + 1,
            text: lines[index].trim(),
            in: enclosing(lines, index),
          })
      }
    }
  }
  return { ...found, tests: [...found.tests].sort() }
}

function showHits(title, hits) {
  if (!hits.length) return [`${title}:`, '  (none)']
  const byFile = new Map()
  for (const hit of hits)
    byFile.set(hit.file, [...(byFile.get(hit.file) ?? []), hit])
  const files = [...byFile]
  const lines = [`${title}:`]
  for (const [file, inFile] of files.slice(0, 20)) {
    lines.push(`  ${file}`)
    for (const hit of inFile.slice(0, 3)) {
      const text =
        hit.text.length > 120 ? hit.text.slice(0, 117) + '...' : hit.text
      lines.push(`    ${hit.line}: ${text}${hit.in ? `  <- ${hit.in}` : ''}`)
    }
  }
  if (files.length > 20) lines.push(`  ... ${files.length - 20} more files`)
  return lines
}

/** The text `--uses` prints for the result of `findUses`. */
export function usesText({ calls, paths, tests }) {
  return [
    ...showHits('routeOf() calls', calls),
    ...showHits('Paths written out', paths),
    `Tests: ${tests.length ? `${tests.length} files` : '(none)'}`,
    ...tests.slice(0, 8).map((file) => `  ${file}`),
    ...(tests.length > 8 ? [`  ... ${tests.length - 8} more`] : []),
  ].join('\n')
}
