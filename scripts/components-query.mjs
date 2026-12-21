// Which component renders which, read from the imports of the source files.
// Pure: it takes the files as `{ path, text }` and returns text. The command
// line is in scripts/components.mjs.
//
// A component is a file `components/<Name>.tsx` (`ui/<name>` for
// `components/ui/<name>/index.tsx`). A file under `src/` that imports one is
// an entry, and its feature is its first directory (`src/mutes/pages.tsx` is
// in `mutes`; `src/routes/mutes/...` is in `routes/mutes`). Type-only imports
// are not renders and do not count. A dynamic `import()` and a component
// named in a string are not seen.
import { dirname, join, normalize } from 'node:path/posix'
import { readModule } from './layers.mjs'

const TEST = /\.(test|spec)\./

/** The id of a component file, or null: `components/ui/button/index.tsx` is `ui/button`. */
export function componentId(path) {
  if (TEST.test(path)) return null
  return /^components\/(.+?)(?:\/index)?\.tsx$/.exec(path)?.[1] ?? null
}

/** The feature of a file under src/ (`src` for a file right under it), or null. */
export function featureOf(path) {
  const parts = path.split('/')
  if (parts[0] !== 'src') return null
  if (parts.length < 3) return 'src'
  return parts[1] === 'routes' && parts.length > 3
    ? `routes/${parts[2]}`
    : parts[1]
}

/** The id of the component an import names, or null. */
export function componentOf(specifier, fromPath, ids) {
  let target
  if (specifier.startsWith('@/components/'))
    target = specifier.slice('@/components/'.length)
  else if (specifier.startsWith('.')) {
    const joined = normalize(join(dirname(fromPath), specifier))
    if (!joined.startsWith('components/')) return null
    target = joined.slice('components/'.length)
  } else return null
  target = target.replace(/\.[jt]sx?$/, '').replace(/\/index$/, '')
  return ids.has(target) ? target : null
}

function importedComponents(path, module, ids, withTypes) {
  const found = []
  for (const { module: specifier, typesOnly } of module.imports) {
    if (typesOnly && !withTypes) continue
    const id = componentOf(specifier, path, ids)
    if (id !== null && !found.includes(id)) found.push(id)
  }
  return found
}

function closure(components, roots) {
  const reach = new Set()
  const stack = [...roots]
  while (stack.length) {
    const id = stack.pop()
    if (reach.has(id)) continue
    reach.add(id)
    stack.push(...components.get(id).children)
  }
  return reach
}

function addAll(map, key, value) {
  map.set(key, [...(map.get(key) ?? []), value])
}

function nodesOf(files, modules) {
  const components = new Map()
  for (const file of files) {
    const id = componentId(file.path)
    if (id !== null)
      components.set(id, {
        id,
        path: file.path,
        client: modules.get(file.path).client,
        children: [],
        parents: [],
        entries: [],
      })
  }
  return components
}

/** Records what a component renders, or an entry of a feature, or a test. */
function link(graph, path, module, ids) {
  const { components, features, tests } = graph
  if (TEST.test(path)) {
    for (const id of importedComponents(path, module, ids, true))
      addAll(tests, id, path)
    return
  }
  const used = importedComponents(path, module, ids, false)
  const own = componentId(path)
  if (own !== null) {
    components.get(own).children = used.filter((id) => id !== own)
    for (const id of components.get(own).children)
      components.get(id).parents.push(own)
    return
  }
  const feature = featureOf(path)
  if (feature === null || used.length === 0) return
  for (const id of used) components.get(id).entries.push(path)
  addAll(features, feature, { path, components: used })
}

/**
 * The graph of `files` (`{ path, text }`, from components/ and src/):
 * `components` (id -> path, client, children, parents, entries),
 * `features` (name -> entries and every component they reach),
 * `reachedBy` (id -> the features that reach it) and `tests` (id -> test files).
 */
export function buildGraph(files) {
  // A file can import a component only through a path with components/ in it
  // (a sibling in components/ itself is read as the file of a component), so
  // the rest of src/ is not parsed.
  const relevant = files.filter(
    (file) =>
      file.path.startsWith('components/') || file.text.includes('components/'),
  )
  const modules = new Map(
    relevant.map((file) => [file.path, readModule(file.path, file.text)]),
  )
  const graph = {
    components: nodesOf(relevant, modules),
    features: new Map(),
    tests: new Map(),
  }
  const ids = new Set(graph.components.keys())
  for (const [path, module] of modules) link(graph, path, module, ids)
  return withReach(graph)
}

function withReach({ components, features, tests }) {
  const reachedBy = new Map()
  const named = new Map()
  for (const [name, entries] of [...features].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const roots = entries.flatMap((entry) => entry.components)
    const reach = closure(components, roots)
    named.set(name, {
      entries: entries.sort((a, b) => a.path.localeCompare(b.path)),
      reach,
    })
    for (const id of reach) addAll(reachedBy, id, name)
  }
  return { components, features: named, reachedBy, tests }
}

function tags(graph, id) {
  const reached = graph.reachedBy.get(id)?.length ?? 0
  return [
    graph.components.get(id).client ? '[client]' : '',
    reached >= 2 ? `[shared ${reached}]` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

function line(depth, text) {
  return `${'  '.repeat(depth)}${text}`
}

function addNode(graph, id, depth, shown, lines) {
  const node = graph.components.get(id)
  const again = shown.has(id) && node.children.length > 0
  lines.push(
    line(
      depth,
      [id, tags(graph, id), again ? '(above)' : ''].filter(Boolean).join(' '),
    ),
  )
  if (again) return
  shown.add(id)
  for (const child of node.children)
    addNode(graph, child, depth + 1, shown, lines)
}

/** The components of one feature, as a tree under each file that imports them. */
export function treeText(graph, feature) {
  const lines = []
  const shown = new Set()
  for (const entry of graph.features.get(feature).entries) {
    lines.push(entry.path)
    for (const id of entry.components) addNode(graph, id, 1, shown, lines)
  }
  return lines.join('\n')
}

function pad(value, width) {
  return String(value).padEnd(width)
}

function importedByNothing(graph) {
  return [...graph.components.values()]
    .filter((node) => node.parents.length === 0 && node.entries.length === 0)
    .map((node) => node.id)
}

/** One line per feature: its entries, the components it reaches, and how many are its own. */
export function summaryText(graph) {
  const rows = [...graph.features].map(([name, { entries, reach }]) => {
    const shared = [...reach].filter((id) => graph.reachedBy.get(id).length > 1)
    return {
      name,
      entries: entries.length,
      reach: reach.size,
      shared: shared.length,
    }
  })
  rows.sort((a, b) => b.reach - a.reach || a.name.localeCompare(b.name))
  const width = Math.max(7, ...rows.map((row) => row.name.length)) + 2
  const nothing = importedByNothing(graph)
  return [
    `${pad('feature', width)}${pad('entries', 9)}${pad('components', 12)}${pad('own', 6)}shared`,
    ...rows.map(
      (row) =>
        `${pad(row.name, width)}${pad(row.entries, 9)}${pad(row.reach, 12)}${pad(row.reach - row.shared, 6)}${row.shared}`,
    ),
    `${rows.length} features, ${graph.components.size} components. A feature's own components are reached by it alone.`,
    ...(nothing.length
      ? [
          `Imported by no file under src/ or components/ (tests aside): ${nothing.join(', ')}`,
        ]
      : []),
    'Narrow with: node scripts/components.mjs <feature> | --shared | --uses <component>',
  ].join('\n')
}

/** The components that two or more features reach, most shared first. */
export function sharedText(graph) {
  const rows = [...graph.reachedBy]
    .filter(([, names]) => names.length > 1)
    .sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))
  if (!rows.length) return 'No component is reached by two features.'
  return rows
    .map(
      ([id, names]) =>
        `${pad(id, 28)}${pad(names.length, 4)}${names.slice(0, 6).join(', ')}${names.length > 6 ? ', ...' : ''}`,
    )
    .join('\n')
}

/** The feature a word names: the exact name, or the one name that contains it. */
export function findFeature(graph, word) {
  if (graph.features.has(word)) return word
  const hits = [...graph.features.keys()].filter((name) => name.includes(word))
  if (hits.length === 1) return hits[0]
  if (hits.length > 1)
    throw new Error(`several features match '${word}': ${hits.join(', ')}`)
  throw new Error(
    `no feature '${word}'. List them with: node scripts/components.mjs`,
  )
}

/** The component a word names: its id, or the one id with that last segment. */
export function findComponent(graph, word) {
  if (graph.components.has(word)) return word
  const hits = [...graph.components.keys()].filter(
    (id) => id.split('/').at(-1) === word,
  )
  if (hits.length === 1) return hits[0]
  if (hits.length > 1)
    throw new Error(
      `several components are named '${word}': ${hits.join(', ')}`,
    )
  throw new Error(
    `no component '${word}'. List them with: node scripts/components.mjs <feature>`,
  )
}

function byFeature(paths) {
  const groups = new Map()
  for (const path of paths) addAll(groups, featureOf(path) ?? '(other)', path)
  return [...groups].sort(([a], [b]) => a.localeCompare(b))
}

/** Who renders a component, which features reach it, and its tests. */
export function usesText(graph, id) {
  const node = graph.components.get(id)
  const reached = graph.reachedBy.get(id) ?? []
  const tests = graph.tests.get(id) ?? []
  return [
    [id, node.path, tags(graph, id)].filter(Boolean).join('  '),
    `rendered by components: ${node.parents.length ? node.parents.join(', ') : '(none)'}`,
    'imported by files under src/:',
    ...(node.entries.length
      ? byFeature(node.entries).map(
          ([feature, paths]) => `  ${feature}: ${paths.join(', ')}`,
        )
      : ['  (none)']),
    `reached by ${reached.length} features: ${reached.length ? reached.join(', ') : '(none)'}`,
    `tests: ${tests.length ? tests.join(', ') : '(none)'}`,
  ].join('\n')
}
