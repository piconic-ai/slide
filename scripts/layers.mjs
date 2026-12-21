// The layer of a source file, read from its name, and what each layer may
// use. See docs/dev/architecture.md. Pure: no file system, no globals.
//
// Imports are read as syntax (`import` and `export ... from`; type-only ones
// do not count). Everything else (`env`, `fetch`, time, randomness, D1 and R2
// handles) is found by matching strings in the body without comments, so the
// net is coarse and passing is not proof. It misses an aliased function, a
// dynamic `import()`, `globalThis.fetch` and traffic inside a library, and it
// can flag `fetch(` or `env.NAME` inside a string or an HTML template. A file
// named `*-routes.ts` is a routes file and is not checked, so review that
// routes only connect. Targets are `src/` and the server components of
// `components/` (no 'use client'); a client component is checked only for
// reading `@/zero/server`. A server component may not call `fetch` either
// (a page may, for the script it carries).
import { dirname, join } from 'node:path/posix'
import ts from 'typescript'

/** Layers, from the name of a file under src/. The first match wins. */
const LAYERS = [
  ['routes', /(^|[-/])(routes|api|middleware)\.tsx?$/],
  // A file under src/routes/ is a route by where it is, whatever its name
  // (the import of one is a relative path like ../routes/mutes/new.get).
  ['routes', /^(src\/|(\.\.\/)+)routes\//],
  ['routes', /(^|\/)route-table\.gen\.ts$/],
  // The foundation of the handlers: defineHandler is for the Worker, so the
  // file is a route's by where it is (zero/shared.ts is pure, by its name).
  ['routes', /^zero\/server\.ts$/],
  ['store', /(^|[-/])store\.ts$/],
  ['client', /(^|[-/])client\.ts$/],
  ['pages', /(^|[-/])pages?\.tsx?$/],
  ['schema', /(^|[-/])schema\.ts$/],
]

/**
 * Packages a layer must not import: a label and the module names it covers.
 * hono/html only builds strings, so every layer may use it.
 */
const HTTP = ['hono', /^hono(\/(?!html$|utils\/html$).*)?$/]
const DATABASE = ['drizzle-orm', /^drizzle-orm(\/.*)?$/]
const AUTH = ['better-auth', /^better-auth(\/.*)?$/]
// defineHandler is for the Worker. Only routes may read it: a page, a store
// or a component that reaches the browser would carry the Worker's code.
const ZERO_SERVER = ['@/zero/server', /^@\/zero\/server$/]

/** What a layer must not do in its code: a label and the pattern. */
const BINDINGS = ['env', /\bc\.env\.|\benv\.[A-Z][A-Z_]+\b/]
// A D1 or R2 handle passed in is the outside world too.
const HANDLES = ['binding', /\b(D1Database|R2Bucket|KVNamespace)\b/]
const NETWORK = ['fetch', /(?<![.\w])fetch\(|\bcreateRemoteJWKSet\(/]
const CLOCK = ['clock', /\bDate\.now\(|\bnew Date\(\)/]
const RANDOM = [
  'random',
  /\bMath\.random\(|\bcrypto\.(randomUUID|getRandomValues)\(/,
]

/**
 * Per layer: the packages, the uses, and the other layers it must not reach.
 * Dependencies point one way: routes -> pages, store, client -> pure.
 */
const RULES = {
  routes: { packages: [], uses: [], layers: [] },
  store: {
    packages: [HTTP, ZERO_SERVER],
    uses: [NETWORK],
    layers: ['client', 'pages', 'routes'],
  },
  client: {
    packages: [HTTP, DATABASE, ZERO_SERVER],
    uses: [BINDINGS, HANDLES],
    layers: ['store', 'pages', 'routes'],
  },
  pages: {
    packages: [DATABASE, AUTH, ZERO_SERVER],
    // A page may carry a script for the browser, so fetch is not judged.
    uses: [BINDINGS, HANDLES, CLOCK, RANDOM],
    layers: ['store', 'client', 'routes'],
  },
  component: {
    packages: [DATABASE, AUTH, ZERO_SERVER],
    uses: [BINDINGS, HANDLES, NETWORK, CLOCK, RANDOM],
    layers: ['store', 'client', 'routes'],
  },
  schema: {
    packages: [HTTP, AUTH, ZERO_SERVER],
    uses: [BINDINGS, HANDLES, NETWORK, CLOCK, RANDOM],
    layers: ['store', 'client', 'routes'],
  },
  pure: {
    packages: [HTTP, DATABASE, AUTH, ZERO_SERVER],
    uses: [BINDINGS, HANDLES, NETWORK, CLOCK, RANDOM],
    layers: ['store', 'client', 'routes'],
  },
}

export function layerOf(path) {
  return LAYERS.find(([, pattern]) => pattern.test(path))?.[0] ?? 'pure'
}

/** Comments name the things a file avoids; they are not uses. */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/ .*$/gm, '')
}

/** True when the declaration brings in types only and vanishes when compiled. */
function typesOnly(declaration) {
  if (ts.isExportDeclaration(declaration)) {
    if (declaration.isTypeOnly) return true
    const names = declaration.exportClause
    return (
      names !== undefined &&
      ts.isNamedExports(names) &&
      names.elements.length > 0 &&
      names.elements.every((element) => element.isTypeOnly)
    )
  }
  const clause = declaration.importClause
  // `import './polyfill'` runs the module.
  if (!clause) return false
  if (clause.isTypeOnly) return true
  const names = clause.namedBindings
  return (
    clause.name === undefined &&
    names !== undefined &&
    ts.isNamedImports(names) &&
    names.elements.length > 0 &&
    names.elements.every((element) => element.isTypeOnly)
  )
}

/**
 * The top-level `import` and `export ... from` declarations of a file, read
 * with the TypeScript parser rather than guessed from the text.
 */
function parseSource(path, source) {
  // The extension decides the grammar: `<T>(value: T) => value` is a generic
  // arrow in .ts and the start of an element in .tsx.
  return ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    false,
    path.endsWith('sx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
}

/** True when the first statement of the file is the `'use client'` directive. */
function startsWithUseClient(file) {
  const first = file.statements[0]
  return Boolean(
    first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.getText(file).slice(1, -1) === 'use client',
  )
}

export function isServerComponent(path, file) {
  return path.startsWith('components/') && !startsWithUseClient(file)
}

function moduleDeclarations(file) {
  return file.statements
    .filter(
      (statement) =>
        (ts.isImportDeclaration(statement) ||
          ts.isExportDeclaration(statement)) &&
        statement.moduleSpecifier !== undefined &&
        ts.isStringLiteral(statement.moduleSpecifier),
    )
    .map((statement) => ({
      module: statement.moduleSpecifier.text,
      typesOnly: typesOnly(statement),
      start: statement.getStart(file),
      end: statement.end,
    }))
}

/**
 * What a file imports or re-exports from, in order, with whether each is types
 * only, and whether it is a client component. For tools that read the
 * structure (scripts/components.mjs).
 */
export function readModule(path, source) {
  const file = parseSource(path, source)
  return {
    client: startsWithUseClient(file),
    imports: moduleDeclarations(file).map(({ module, typesOnly }) => ({
      module,
      typesOnly,
    })),
  }
}

/** The modules a file loads when it runs. */
export function runtimeImports(path, source) {
  return runtimeModules(moduleDeclarations(parseSource(path, source)))
}

function runtimeModules(declarations) {
  return declarations
    .filter((declaration) => !declaration.typesOnly)
    .map((declaration) => declaration.module)
}

/**
 * A relative path to zero/server is the same import as the alias, so it is
 * judged the same way (../zero/server from a page, ./server from zero/shared).
 */
function asAlias(path, module) {
  return module.startsWith('.') &&
    join(dirname(path), module).replace(/\.tsx?$/, '') === 'zero/server'
    ? '@/zero/server'
    : module
}

/** The source without its module declarations, which are judged by name. */
function body(declarations, source) {
  return declarations
    .toReversed()
    .reduce(
      (text, { start, end }) => text.slice(0, start) + text.slice(end),
      source,
    )
}

/** The labels of what the file uses although its layer forbids it. */
export function violations(path, source) {
  const file = parseSource(path, source)
  const component = isServerComponent(path, file)
  const declarations = moduleDeclarations(file)
  const modules = runtimeModules(declarations).map((module) =>
    asAlias(path, module),
  )
  if (path.startsWith('components/') && !component)
    return modules.some((module) => ZERO_SERVER[1].test(module))
      ? [ZERO_SERVER[0]]
      : []
  const rules = component ? RULES.component : RULES[layerOf(path)]
  const code = withoutComments(body(declarations, source))
  const relative = modules.filter((module) => module.startsWith('.'))
  return [
    ...rules.packages
      .filter(([, pattern]) => modules.some((module) => pattern.test(module)))
      .map(([label]) => label),
    ...rules.uses
      .filter(([, pattern]) => pattern.test(code))
      .map(([label]) => label),
    ...rules.layers.filter((layer) =>
      relative.some((module) => layerOf(`${module}.ts`) === layer),
    ),
  ]
}
