// Writes the route table, src/app/route-table.gen.ts, from the files under
// src/routes/: the path of a file is its route (the rules are in
// scripts/route-table-rules.mjs). `--check` fails when the file is out of date.
// See docs/dev/architecture.md.
//
//   node scripts/route-table.mjs [--check]
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  duplicateMiddlewareErrors,
  exportsConstraints,
  exportsEarly,
  exportsOnError,
  fileRoute,
  middlewareOf,
  renderTable,
} from './route-table-rules.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = 'src/app/route-table.gen.ts'

/** Every file below `dir`, as paths relative to it, in a stable order. */
export function filesBelow(dir) {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(join(ROOT, dir).length + 1)
        .replaceAll('\\', '/'),
    )
    .sort()
}

/** The table as it should be, formatted the way the repository is. */
export function currentTable() {
  const routes = []
  const middlewares = []
  const middlewarePaths = []
  const errors = []
  for (const path of filesBelow('src/routes')) {
    const module = '../routes/' + path.replace(/\.tsx?$/, '')
    const middleware = middlewareOf(path)
    if (middleware instanceof Error) {
      errors.push(middleware.message)
      continue
    }
    if (middleware) {
      middlewarePaths.push(path)
      middlewares.push({ ...middleware, module })
      continue
    }
    const route = fileRoute(path)
    if (route === null) continue
    if (route instanceof Error) errors.push(route.message)
    else {
      const text = readFileSync(join(ROOT, 'src/routes', path), 'utf8')
      routes.push({
        ...route,
        module,
        constraints: exportsConstraints(text),
        early: exportsEarly(text),
        onError: exportsOnError(text),
      })
    }
  }
  errors.push(...duplicateMiddlewareErrors(middlewarePaths))
  if (errors.length) throw new Error(errors.join('\n'))
  const raw = renderTable(routes, middlewares)
  return execFileSync('node_modules/.bin/oxfmt', ['--stdin-filepath=' + OUT], {
    cwd: ROOT,
    input: raw,
    encoding: 'utf8',
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const table = currentTable()
  if (process.argv.includes('--check')) {
    if (readFileSync(join(ROOT, OUT), 'utf8') !== table) {
      console.error(`${OUT} is out of date: run node scripts/route-table.mjs`)
      process.exit(1)
    }
  } else writeFileSync(join(ROOT, OUT), table)
}
