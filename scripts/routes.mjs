// Lists the HTTP routes (the files under src/routes/), finds what refers to
// one, and prints its handler. The rules are in scripts/route-table-rules.mjs
// and the questions in scripts/routes-query.mjs; see docs/dev/architecture.md.
//
//   node scripts/routes.mjs                  one line per first path segment: route count, where
//   node scripts/routes.mjs <word>...        every route whose method, path or file has all the words
//   node scripts/routes.mjs --uses <route>   what refers to a route: routeOf() calls, hand-written paths, tests
//                                            (a path with no route is searched too)
//   node scripts/routes.mjs --open <route>   print the handler of one route (--head N lines, default 80;
//                                            --app operator|content|home when the path is in two apps)
//
// <route> is 'POST /mutes/:handle/release', or just the path. A route of
// another app (`@operator`, `@content`, `@home`) is marked with its app.
// --uses reads src/, components/ and public/share.js, and says which top-level
// function or component each hit sits in (<- name). A written path is matched
// by its shape, so it cannot tell a parameter route from a sibling of the same
// shape, nor the method; a path put together with + or followed by `${...}` is
// not found. routeOf() calls are exact.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  compareRoutes,
  exportsConstraints,
  exportsEarly,
  exportsOnError,
  fileRoute,
  sortByApp,
} from './route-table-rules.mjs'
import { filesBelow } from './route-table.mjs'
import {
  exactly,
  findUses,
  matching,
  parseRoute,
  rowText,
  summary,
  usesText,
} from './routes-query.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HELP = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('//'))
  .map((line) => line.slice(3))
  .join('\n')

/** Every route that is a file, in the order of the generated route table. */
export function loadRoutes() {
  const routes = []
  for (const path of filesBelow('src/routes')) {
    const route = fileRoute(path)
    if (route === null) continue
    if (route instanceof Error) throw route
    routes.push({ ...route, file: `src/routes/${path}` })
  }
  return sortByApp(routes, compareRoutes)
}

function loadSources() {
  const files = [
    ...filesBelow('src').map((path) => `src/${path}`),
    ...filesBelow('components').map((path) => `components/${path}`),
    'public/share.js',
  ].filter(
    (path) =>
      /\.(tsx?|js)$/.test(path) && path !== 'src/app/route-table.gen.ts',
  )
  return files.map((path) => ({
    path,
    text: readFileSync(join(ROOT, path), 'utf8'),
  }))
}

function findOne(routes, text, app) {
  const wanted = parseRoute(text)
  const hits = exactly(routes, wanted).filter(
    (route) => app === undefined || route.app === app,
  )
  if (!hits.length)
    throw new Error(
      `no route '${text}'. List them with: node scripts/routes.mjs <word>`,
    )
  if (hits.length > 1)
    throw new Error(
      `several routes for '${text}', name the method or the app (--app main|operator|content|home):\n${hits.map((r) => '  ' + rowText(r)).join('\n')}`,
    )
  return hits[0]
}

// A path with no route is searched too: it finds links left behind by a
// removed route, or the places to change before a route is added.
function usesOf(routes, text) {
  const wanted = parseRoute(text)
  const known = exactly(routes, wanted).length > 0
  const found = usesText(findUses(loadSources(), wanted, routes))
  return known
    ? found
    : `(no such route in src/routes/; searched anyway)\n${found}`
}

function openText(route, head) {
  const text = readFileSync(join(ROOT, route.file), 'utf8')
  const flags = [
    exportsEarly(text) && 'early',
    exportsConstraints(text) && 'constraints',
    exportsOnError(text) && 'onError',
  ].filter(Boolean)
  const lines = text.replace(/\n$/, '').split('\n')
  const shown = lines.slice(0, head).map((line, i) => `${i + 1}\t${line}`)
  return [
    rowText(route),
    ...(flags.length ? [`exports: ${flags.join(', ')}`] : []),
    ...shown,
    ...(lines.length > head
      ? [`... ${lines.length - head} more lines in ${route.file}`]
      : []),
  ].join('\n')
}

/** The words, and the options with a value, of a command line. */
function parseArguments(argv) {
  const words = []
  const option = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') option.help = true
    else if (['--uses', '--open', '--head', '--app'].includes(arg)) {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`)
      option[arg.slice(2)] = argv[++i]
    } else words.push(arg)
  }
  return { words, option }
}

function listText(routes, words) {
  const hits = matching(routes, words)
  if (!hits.length) throw new Error('No route matches.')
  return [
    ...hits.slice(0, 60).map(rowText),
    ...(hits.length > 60
      ? [`... ${hits.length - 60} more. Add words to narrow.`]
      : []),
  ].join('\n')
}

/** The text a command line prints; throws an Error with the message to print. */
export function run(argv) {
  const { words, option } = parseArguments(argv)
  if (option.help) return HELP
  const head = Number(option.head ?? 80)
  if (!Number.isInteger(head) || head < 1)
    throw new Error('--head needs a number of lines, 1 or more')
  const routes = loadRoutes()
  if (option.uses !== undefined) return usesOf(routes, option.uses)
  if (option.open !== undefined)
    return openText(findOne(routes, option.open, option.app), head)
  return words.length ? listText(routes, words) : summary(routes)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(run(process.argv.slice(2)))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
