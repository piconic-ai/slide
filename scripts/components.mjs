// Shows which components a feature is made of, and what uses one. The reading
// of the imports is in scripts/components-query.mjs; see docs/dev/architecture.md.
//
//   node scripts/components.mjs                  one line per feature: entry files, components reached, own and shared
//   node scripts/components.mjs <feature>        the components of a feature as a tree under each file of src/ that imports them
//   node scripts/components.mjs --shared         the components that two or more features reach
//   node scripts/components.mjs --uses <name>    who renders a component, which features reach it, its tests
//
// <feature> is the first directory under src/ (`mutes`), or `routes/<dir>` for
// src/routes/<dir>/; a part of the name is enough when only one matches.
// <name> is a component id (`Notice`, `ui/button`) or its last segment.
// In a tree, `[client]` is a 'use client' component, `[shared N]` one that N
// features reach, and `(above)` one already printed with its children.
// Only imports are read: a type-only import is not a render, and a dynamic
// import() or a component named in a string is not seen.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filesBelow } from './route-table.mjs'
import {
  buildGraph,
  findComponent,
  findFeature,
  sharedText,
  summaryText,
  treeText,
  usesText,
} from './components-query.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HELP = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('//'))
  .map((line) => line.slice(3))
  .join('\n')

/** The graph of the components and the files that import them. */
export function loadGraph() {
  const files = [
    ...filesBelow('src').map((path) => `src/${path}`),
    ...filesBelow('components').map((path) => `components/${path}`),
  ]
    .filter((path) => /\.tsx?$/.test(path))
    .map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }))
  return buildGraph(files)
}

function checkArguments(argv) {
  const [first] = argv
  if (first === '--uses') {
    if (argv.length !== 2) throw new Error('--uses takes one component')
    return
  }
  if (argv.length > 1 || (first?.startsWith('-') && first !== '--shared'))
    throw new Error(`unknown arguments: ${argv.join(' ')}. See --help.`)
}

/**
 * The text a command line prints; throws an Error with the message to print.
 * The graph is read from the files unless one is given (reading it takes
 * seconds, so a test reads it once).
 */
export function run(argv, loaded) {
  if (argv.includes('-h') || argv.includes('--help')) return HELP
  checkArguments(argv)
  const graph = loaded ?? loadGraph()
  if (argv[0] === '--uses')
    return usesText(graph, findComponent(graph, argv[1]))
  if (argv[0] === '--shared') return sharedText(graph)
  if (argv.length === 1) return treeText(graph, findFeature(graph, argv[0]))
  return summaryText(graph)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(run(process.argv.slice(2)))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
