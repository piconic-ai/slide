// The plan of the codemod that splits the routes one file registers on a Hono
// app into one file per route under src/routes/: which files to write, and
// what goes in them. All pure; the command that reads the source and writes
// the files is scripts/split-routes.mjs.
//
// A declaration that one route uses moves into that route's file. One that
// several routes use goes to the shared file, exported. Imports are kept only
// where something uses them, and rewritten for the new place.
import { dirname, posix } from 'node:path'
import ts from 'typescript'
import { METHODS } from './route-table-rules.mjs'

/** The names a declaration statement introduces, or null if it is not one. */
function declaredNames(statement) {
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.flatMap((d) =>
      ts.isIdentifier(d.name) ? [d.name.text] : [],
    )
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement)
  )
    return statement.name ? [statement.name.text] : []
  return null
}

/** The identifiers a node mentions, without property names. */
function mentions(node) {
  const names = new Set()
  const visit = (child) => {
    if (ts.isIdentifier(child)) {
      const parent = child.parent
      const isPropertyName =
        (ts.isPropertyAccessExpression(parent) && parent.name === child) ||
        (ts.isPropertyAssignment(parent) && parent.name === child) ||
        (ts.isQualifiedName(parent) && parent.right === child) ||
        (ts.isJsxAttribute(parent) && parent.name === child)
      if (!isPropertyName) names.add(child.text)
    }
    ts.forEachChild(child, visit)
  }
  visit(node)
  return names
}

function leadingComments(file, node) {
  const text = file.text
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []
  return ranges.map((r) => text.slice(r.pos, r.end)).join('\n')
}

/** What one import declaration brings in, one entry per local name. */
function importEntries(statement) {
  const clause = statement.importClause
  if (!clause) return []
  const module = statement.moduleSpecifier.text
  const typeOnly = clause.isTypeOnly
  const bindings = clause.namedBindings
  const named = bindings && ts.isNamedImports(bindings) ? bindings.elements : []
  return [
    ...(clause.name
      ? [{ local: clause.name.text, module, kind: 'default', typeOnly }]
      : []),
    ...(bindings && ts.isNamespaceImport(bindings)
      ? [{ local: bindings.name.text, module, kind: 'namespace', typeOnly }]
      : []),
    ...named.map((element) => ({
      local: element.name.text,
      imported: (element.propertyName ?? element.name).text,
      module,
      kind: 'named',
      typeOnly: typeOnly || element.isTypeOnly,
    })),
  ]
}

/** What each import of the file brings in, one entry per local name. */
function importedNames(file) {
  return file.statements.filter(ts.isImportDeclaration).flatMap(importEntries)
}

/** `{ a, type B, c as d }` for the named entries of one module. */
function namedList(named, list) {
  const names = named.map((e) => {
    const name =
      e.imported === e.local ? e.local : `${e.imported} as ${e.local}`
    return e.typeOnly && !list.every((x) => x.typeOnly) ? `type ${name}` : name
  })
  return `{ ${names.join(', ')} }`
}

/** One import line for the entries of one module. */
function importLine(module, list, rewrite) {
  const def = list.find((e) => e.kind === 'default')
  const ns = list.find((e) => e.kind === 'namespace')
  const named = list.filter((e) => e.kind === 'named')
  const parts = [
    ...(def ? [def.local] : []),
    ...(ns ? [`* as ${ns.local}`] : []),
    ...(named.length ? [namedList(named, list)] : []),
  ]
  const whole = list.every((e) => e.typeOnly) ? 'import type' : 'import'
  return `${whole} ${parts.join(', ')} from '${rewrite(module)}'`
}

/** The import lines for the names that `used` contains. */
function renderImports(entries, used, rewrite) {
  const byModule = new Map()
  for (const entry of entries.filter((e) => used.has(e.local))) {
    byModule.set(entry.module, [...(byModule.get(entry.module) ?? []), entry])
  }
  return [...byModule].map(([module, list]) =>
    importLine(module, list, rewrite),
  )
}

/** The route's path on the whole: the mount, then the path below it. */
function fullPath(mount, subpath) {
  return subpath === '/' ? mount : posix.join(mount, subpath)
}

/** Where the file of a route goes, relative to the routes directory. */
export function fileOf(mount, subpath, method, ext, hasChildren) {
  const path = fullPath(mount, subpath)
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((s) => s.replace(/^:(.+)$/, '[$1]'))
  const name = hasChildren || segments.length === 0 ? 'index' : segments.pop()
  return [...segments, `${name}.${method}${ext}`].join('/')
}

/** Why the app's declaration cannot be left out, or null. */
function appProblem(statement, app) {
  // Anything chained onto the app (.use, .route) would be lost.
  const declaration = ts.isVariableStatement(statement)
    ? statement.declarationList.declarations.find(
        (d) => ts.isIdentifier(d.name) && d.name.text === app,
      )
    : undefined
  const init = declaration?.initializer
  return init && ts.isNewExpression(init)
    ? null
    : `${app} is not created by \`new Hono()\`: not split`
}

/** `app.get('/path', handler)` as a route, or null. */
function routeCall(statement, app) {
  const call = ts.isExpressionStatement(statement) ? statement.expression : null
  const target = call && ts.isCallExpression(call) ? call.expression : null
  if (!target || !ts.isPropertyAccessExpression(target)) return null
  const [path, handler] = call.arguments
  const isRoute =
    ts.isIdentifier(target.expression) &&
    target.expression.text === app &&
    METHODS.includes(target.name.text) &&
    call.arguments.length === 2 &&
    ts.isStringLiteral(path)
  return isRoute
    ? { method: target.name.text, subpath: path.text, handler, statement }
    : null
}

function declare(statement, names, app, decls, problems) {
  if (names.includes(app)) {
    const problem = appProblem(statement, app)
    if (problem) problems.push(problem)
    return
  }
  const exported = statement.modifiers?.some(
    (m) => m.kind === ts.SyntaxKind.ExportKeyword,
  )
  if (exported) problems.push(`${names.join(', ')} is exported: not moved`)
  const entry = { names, statement }
  for (const name of names) decls.set(name, entry)
}

function place(file, statement, app, routes, problems) {
  const route = routeCall(statement, app)
  if (route) routes.push(route)
  else {
    const line =
      file.getLineAndCharacterOfPosition(statement.getStart()).line + 1
    problems.push(
      `line ${line}: not a route with a string path and one handler: ${statement.getText().slice(0, 60)}`,
    )
  }
}

/** The declarations, the routes, and what could not be placed. */
function collect(file, app) {
  const decls = new Map()
  const routes = []
  const problems = []
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) {
      // `import './setup'` brings in no name, so no route could say it needs it.
      if (!statement.importClause)
        problems.push(
          `${statement.moduleSpecifier.text} is imported for its effect: not moved`,
        )
      continue
    }
    const names = declaredNames(statement)
    if (names) declare(statement, names, app, decls, problems)
    else place(file, statement, app, routes, problems)
  }
  return { decls, routes, problems }
}

/** The declarations that `names` need, through the ones they use. */
function reach(decls, names) {
  const seen = new Set()
  const walk = (name) => {
    const entry = decls.get(name)
    if (!entry || seen.has(entry)) return
    seen.add(entry)
    for (const used of mentions(entry.statement)) walk(used)
  }
  for (const name of names) walk(name)
  return seen
}

/** What each route needs, and which declarations are shared or unused. */
function classify(routes, decls) {
  const needs = routes.map((route) => reach(decls, mentions(route.handler)))
  const usedBy = new Map()
  for (const set of needs)
    for (const entry of set) usedBy.set(entry, (usedBy.get(entry) ?? 0) + 1)
  // One statement may declare several names; it is one entry.
  const entries = [...new Set(decls.values())]
  return {
    needs,
    shared: entries.filter((entry) => (usedBy.get(entry) ?? 0) >= 2),
    unused: entries.filter((entry) => !usedBy.has(entry)),
  }
}

const byPosition = (a, b) => a.statement.pos - b.statement.pos

function renderShared(context, entries) {
  const { file, imports, rewriteFrom, shared } = context
  const body = entries.toSorted(byPosition).map(({ statement }) => {
    const comments = leadingComments(file, statement)
    return `${comments ? comments + '\n' : ''}export ${statement.getText()}`
  })
  const used = new Set(entries.flatMap((e) => [...mentions(e.statement)]))
  return {
    path: shared,
    text: [
      ...renderImports(imports, used, rewriteFrom(shared)),
      '',
      body.join('\n\n'),
      '',
    ].join('\n'),
  }
}

/** The file of `route`: a route under another one's path is a directory. */
function routePath(context, route) {
  const { mount, outDir, ext, routes } = context
  const hasChildren = routes.some(
    (other) =>
      other !== route &&
      fullPath(mount, other.subpath).startsWith(
        fullPath(mount, route.subpath) + '/',
      ),
  )
  return posix.join(
    outDir,
    fileOf(mount, route.subpath, route.method, ext, hasChildren),
  )
}

function importFromShared(context, path, names) {
  if (!names.length) return []
  const module = posix.relative(
    dirname(path),
    context.shared.replace(/\.tsx?$/, ''),
  )
  const target = module.startsWith('.') ? module : './' + module
  return [`import { ${names.join(', ')} } from '${target}'`]
}

function renderRoute(context, route, needed) {
  const { file, imports, rewriteFrom, sharedNames } = context
  const path = routePath(context, route)
  const inline = [...needed]
    .filter((entry) => !sharedNames.has(entry.names[0]))
    .toSorted(byPosition)
  const used = new Set(mentions(route.handler))
  for (const entry of inline)
    for (const name of mentions(entry.statement)) used.add(name)
  const fromShared = [...needed]
    .filter((entry) => sharedNames.has(entry.names[0]))
    .flatMap((entry) => entry.names)
  const comments = leadingComments(file, route.statement)
  const lines = [
    ...renderImports(imports, used, rewriteFrom(path)),
    ...importFromShared(context, path, fromShared),
    '',
    ...inline.map((entry) => {
      const c = leadingComments(file, entry.statement)
      return `${c ? c + '\n' : ''}${entry.statement.getText()}\n`
    }),
    `${comments ? comments + '\n' : ''}export default ${route.handler.getText()}`,
    '',
  ]
  return { path, text: lines.join('\n') }
}

/** Import paths of the source, as they read from the file `fromFile`. */
function rewriter(sourcePath) {
  const sourceDir = dirname(sourcePath)
  return (fromFile) => (module) => {
    if (!module.startsWith('.')) return module
    const target = posix.join(sourceDir, module)
    const rel = posix.relative(dirname(fromFile), target)
    return rel.startsWith('.') ? rel : `./${rel}`
  }
}

/** Messages for files that two routes would both be written to. */
function fileClashes(files) {
  const written = new Set()
  const clashes = []
  for (const { path } of files) {
    if (written.has(path))
      clashes.push(`two routes would be written to the same file: ${path}`)
    written.add(path)
  }
  return clashes
}

/**
 * Splits `source` (the text of `sourcePath`). `shared` is where declarations
 * that several routes use go; `outDir` is the routes directory. Returns the
 * files to write, and anything it could not place.
 */
export function splitRoutes({
  source,
  sourcePath,
  app,
  mount,
  shared,
  outDir,
}) {
  const ext = sourcePath.endsWith('x') ? '.tsx' : '.ts'
  const file = ts.createSourceFile(
    sourcePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ext === '.tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const { decls, routes, problems } = collect(file, app)
  if (problems.length) return { files: [], problems }

  const { needs, shared: sharedEntries, unused } = classify(routes, decls)
  for (const entry of unused) problems.push(`${entry.names} is not used`)
  const context = {
    file,
    ext,
    mount,
    outDir,
    shared,
    routes,
    imports: importedNames(file),
    rewriteFrom: rewriter(sourcePath),
    sharedNames: new Set(sharedEntries.flatMap((e) => e.names)),
  }
  const files = [
    ...(sharedEntries.length ? [renderShared(context, sharedEntries)] : []),
    ...routes.map((route, i) => renderRoute(context, route, needs[i])),
  ]
  // A clash would overwrite a route: write nothing.
  const clashes = fileClashes(files)
  return clashes.length
    ? { files: [], problems: [...problems, ...clashes] }
    : { files, problems }
}
