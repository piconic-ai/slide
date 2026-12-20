// A codemod: split the routes that one file registers on a Hono app into one
// file per route under src/routes/ (see scripts/route-table.mjs). The plan is
// made by scripts/split-routes-plan.mjs; this file reads the source and writes
// the files.
//
//   node scripts/split-routes.mjs src/mutes/routes.ts \
//     --app muteForms --mount /mutes --shared src/mutes/shared-routes.ts
//   node scripts/split-routes.mjs src/decks/routes.ts \
//     --app deckForms=/my/slides --app deckApi=/api/slides
//
// It prints the plan. With --write it writes the files and formats them. It
// does not delete the source or change the code that mounts the app: do that
// by hand, then run scripts/route-table.mjs.
//
// Limits
// Each app may register one onError handler by name.
// --early applies to every route and cannot be used under directory middleware.
// Middleware token comparison can miss whitespace inside regex literals
// and differences in automatic semicolon insertion.
// At a shared mount, registration order is unchecked when an app with use
// is mounted between another app's routes.
// route-table.mjs rejects overlaps differing only by parameter name (:id vs :slug).
// Hono runs routes in registration order; the file router puts static segments
// before parameters before a wildcard, and parent middleware before child.
// A source that depends on another order (a wildcard route before a static
// one, a child use before its parent, a regex parameter spanning segments
// before a use) is not detected.
// A use on an exact path becomes a directory middleware, which also covers the
// paths below it (use('/a') guards /a/x as well).
// The directory middleware of a use runs outside the onError that the same app
// has: a middleware that throws is answered by the parent app's handler.
// A for-of loop over an array that the source mutates before the loop
// (push, splice) expands only the literal elements.
// Always review the diff and regenerate the route table to verify the output.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rewriteImports } from './rewrite-imports.mjs'
import { exportedString, splitRoutes } from './split-routes-plan.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function formatted(path, text) {
  return execFileSync(
    join(ROOT, 'node_modules/.bin/oxfmt'),
    [`--stdin-filepath=${path}`],
    { cwd: ROOT, input: text, encoding: 'utf8' },
  )
}

function rewriteConsumers(moved) {
  const skip = new Set([posix.normalize(moved.from), posix.normalize(moved.to)])
  for (const filePath of globSync(
    '{src,components,scripts}/**/*.{ts,tsx,mjs}',
    { cwd: ROOT },
  )) {
    if (skip.has(filePath)) continue
    const path = join(ROOT, filePath)
    const text = readFileSync(path, 'utf8')
    const result = rewriteImports({ text, filePath, moved })
    for (const { line, names } of result.conflicts) {
      console.error(
        `! ${filePath}:${line}: ${names.join(', ')} is still imported from ${moved.from}`,
      )
    }
    if (result.text !== text)
      writeFileSync(path, formatted(filePath, result.text))
  }
}

const args = process.argv.slice(2)
const flag = (name) =>
  args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined

function appOptions(args) {
  const values = args.flatMap((arg, i) =>
    arg === '--app' ? [args[i + 1]] : [],
  )
  const mount = flag('mount')
  if (
    values.length === 1 &&
    values[0] &&
    !values[0].includes('=') &&
    mount !== undefined
  )
    return [{ name: values[0], mount }]
  if (!values.length || args.includes('--mount'))
    throw new Error('Use --app name --mount path or repeat --app name=path')
  return values.map((value) => {
    const separator = value?.indexOf('=') ?? -1
    if (separator < 1) throw new Error('Expected --app name=path')
    return {
      name: value.slice(0, separator),
      mount: value.slice(separator + 1),
    }
  })
}

function resolver(from, depth = 0) {
  return (specifier, name) => {
    if (depth >= 3 || !/^\.{1,2}\//.test(specifier)) return
    const base = join(dirname(from), specifier)
    const path = [base + '.ts', base + '.tsx', join(base, 'index.ts')].find(
      existsSync,
    )
    if (path)
      return exportedString(
        path,
        readFileSync(path, 'utf8'),
        name,
        resolver(path, depth + 1),
      )
  }
}

const sourcePath = args[0]
const result = splitRoutes({
  source: readFileSync(join(ROOT, sourcePath), 'utf8'),
  sourcePath,
  resolveImported: resolver(join(ROOT, sourcePath)),
  apps: appOptions(args),
  early: args.includes('--early'),
  shared: flag('shared') ?? posix.join(dirname(sourcePath), 'shared-routes.ts'),
  outDir: flag('out') ?? 'src/routes',
})
for (const problem of result.problems) console.error(`! ${problem}`)
if (result.problems.length && !result.files.length) process.exit(1)
for (const { path, text } of result.files) {
  console.log(`${args.includes('--write') ? 'write' : 'plan '} ${path}`)
  if (args.includes('--write')) {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true })
    writeFileSync(join(ROOT, path), formatted(path, text))
  }
}
if (args.includes('--write') && result.moved) rewriteConsumers(result.moved)
