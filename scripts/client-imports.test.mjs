import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dirname, join } from 'node:path/posix'
import { expect, test } from 'vitest'
import { readModule } from './layers.mjs'

const root = resolve(import.meta.dirname, '..')

/**
 * What no page may bring to a reader: a parser of 40 KB and a schema of the
 * whole database, both gzipped, for what a few lines can check. A component
 * that only needs to know a handle, a name or a word from another asks a module
 * that loads neither (src/share/handle-name.ts, src/decks/deck-name.ts).
 */
const SERVER_ONLY = ['zod', 'drizzle-orm', 'drizzle-zod', 'better-auth']

const files = new Map(
  globSync(['components/**/*.tsx', '{src,zero}/**/*.{ts,tsx}'], { cwd: root })
    .filter((path) => !/\.(test|spec)\./.test(path))
    .map((path) => {
      const text = readFileSync(resolve(root, path), 'utf8')
      return [path, readModule(path, text)]
    }),
)

/** The source file that an import names, or null for a package. */
function fileOf(from, specifier) {
  // `@/` is the root of the repository (tsconfig.json).
  const path = specifier.startsWith('@/')
    ? specifier.slice('@/'.length)
    : specifier.startsWith('.') && join(dirname(from), specifier)
  if (!path) return null
  const file = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((end) => path + end)
    .find((name) => files.has(name))
  if (!file && !/\.(json|css|svg)$/.test(path))
    throw new Error(`${from} loads ${specifier}, which is no source here`)
  return file ?? null
}

const packageOf = (specifier) =>
  SERVER_ONLY.find(
    (name) => specifier === name || specifier.startsWith(name + '/'),
  )

/** The shortest way from a component to each of those packages, as a line. */
function waysOut(start) {
  const before = new Map([[start, null]])
  const found = []
  for (const path of before.keys())
    for (const { module, typesOnly } of files.get(path).imports) {
      if (typesOnly) continue
      const name = packageOf(module)
      if (name) {
        const way = [name]
        for (let at = path; at !== null; at = before.get(at)) way.unshift(at)
        found.push(way.join(' > '))
        continue
      }
      const next = fileOf(path, module)
      if (next !== null && !before.has(next)) before.set(next, path)
    }
  return found
}

/** What is built for the browser beside the components, as the builds name it. */
const entries = globSync('vite{,.*}.config.ts', { cwd: root }).flatMap((name) =>
  [
    ...readFileSync(resolve(root, name), 'utf8').matchAll(
      /'(src\/[^']+\.tsx?)'/g,
    ),
  ].map(([, path]) => path),
)

test('Given all that is built for the browser, when what it loads is followed, then none of it is made for the server', () => {
  const components = [...files.keys()].filter(
    (path) => path.startsWith('components/') && files.get(path).client,
  )
  expect(components.length).toBeGreaterThan(50)
  expect(entries).toEqual(
    expect.arrayContaining([
      'src/drops/browser.ts',
      'src/offline/sw-client.ts',
      'src/site/router-entry.ts',
    ]),
  )
  expect([...components, ...entries].flatMap(waysOut)).toEqual([])
})
