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
function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : bindingNames(element.name),
  )
}

function declaredNames(statement) {
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.flatMap((d) =>
      bindingNames(d.name),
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

// Ignore escaped braces and braces in character classes, but keep every slash.
function* patternDelimiters(path, start) {
  let inClass = false
  let escaped = false
  for (let i = start; i < path.length; i++) {
    const char = path[i]
    if (char === '/') yield char
    if (escaped) {
      escaped = false
      continue
    }
    if (char === '\\') escaped = true
    if (char === '[') inClass = true
    if (char === ']') inClass = false
    if (!inClass && (char === '{' || char === '}')) yield char
  }
}

function patternHasSlash(path, start) {
  let depth = 1
  for (const char of patternDelimiters(path, start)) {
    if (char === '/') return true
    if (char === '{') depth++
    if (char === '}' && --depth === 0) return false
  }
  return false
}

function parsePath(path) {
  const constraints = new Map()
  const names = new Set()
  let problem
  const subpath = path.replace(
    /:(\w+)(?:\{([^/]+)\})?(\?)?(?=\/|$)/g,
    (_, name, pattern, optional) => {
      if (optional) problem ??= `optional parameter :${name} is not supported`
      if (names.has(name)) {
        problem ??= `parameter :${name} appears twice`
        return ':' + name
      }
      names.add(name)
      if (pattern) constraints.set(name, pattern)
      return ':' + name
    },
  )
  if (subpath.split('/').slice(0, -1).includes('*'))
    problem ??= 'a wildcard must be the last path segment'
  if (problem) return { problem }
  return { subpath, constraints }
}

/** Where the file of a route goes, relative to the routes directory. */
function indexProblems(entries) {
  const problems = []
  for (const { group, route } of entries) {
    const path = fullPath(group.mount, route.subpath)
    if (posix.basename(path) === 'index')
      problems.push(`${path} ends in the reserved segment index: not split`)
    if (path.split('/')[1] === 'well-known')
      problems.push(
        `${path} starts with well-known, which stands for /.well-known: not split`,
      )
  }
  return problems
}

export function fileOf(mount, subpath, method, ext, hasChildren) {
  const path = parsePath(fullPath(mount, subpath)).subpath
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((s) => s.replace(/^:(.+)$/, '[$1]'))
  if (segments[0] === '.well-known') segments[0] = 'well-known'
  if (segments.at(-1) === '*') segments[segments.length - 1] = '[...rest]'
  const name =
    hasChildren ||
    segments.length === 0 ||
    (method !== 'use' && segments.at(-1).startsWith('_'))
      ? 'index'
      : segments.pop()
  return [...segments, `${name}.${method}${ext}`].join('/')
}

/** Why the app's declaration cannot be left out, or null. */
function appProblem(statement, app) {
  if (
    ts.isVariableStatement(statement) &&
    statement.declarationList.declarations.length > 1
  )
    return `${app} must be the only declarator in its statement`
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

function stringBindings(imports, resolveImported) {
  const constants = new Map()
  const named = new Map(
    imports
      .filter((e) => e.kind === 'named' && !e.typeOnly)
      .map((e) => [e.local, e]),
  )
  return {
    set: (name, value) => constants.set(name, value),
    get(name) {
      const entry = named.get(name)
      if (entry && !constants.has(name))
        constants.set(name, resolveImported?.(entry.module, entry.imported))
      return constants.get(name)
    },
  }
}

export function exportedString(sourcePath, source, name, resolveImported) {
  const file = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest)
  const constants = stringBindings(importedNames(file), resolveImported)
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    collectStrings(statement, constants)
    if (
      statement.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      ) &&
      statement.declarationList.declarations.some(
        (d) => ts.isIdentifier(d.name) && d.name.text === name,
      )
    )
      return constants.get(name)
  }
}

function collectStrings(statement, constants) {
  if (!ts.isVariableStatement(statement)) return
  const list = statement.declarationList
  if (!(list.flags & ts.NodeFlags.Const)) return
  for (const { name, initializer } of list.declarations) {
    if (!ts.isIdentifier(name) || !initializer) continue
    const value =
      arrayValue(initializer, constants) ?? stringValue(initializer, constants)
    if (value !== undefined) constants.set(name.text, value)
  }
}

function arrayValue(node, constants) {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return arrayValue(node.expression, constants)
  if (ts.isIdentifier(node)) {
    const value = constants.get(node.text)
    return Array.isArray(value) ? value : undefined
  }
  if (!ts.isArrayLiteralExpression(node)) return
  const values = node.elements.map((item) => stringValue(item, constants))
  if (values.every((value) => typeof value === 'string')) return values
}

function stringValue(node, constants) {
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isIdentifier(node)) {
    const value = constants.get(node.text)
    return typeof value === 'string' ? value : undefined
  }
  if (ts.isParenthesizedExpression(node))
    return stringValue(node.expression, constants)
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  )
    return concatenatedValue(node, constants)
  if (ts.isTemplateExpression(node)) return templateValue(node, constants)
}

function concatenatedValue(node, constants) {
  const left = stringValue(node.left, constants)
  const right = stringValue(node.right, constants)
  if (left !== undefined && right !== undefined) return left + right
}

function templateValue(node, constants) {
  let value = node.head.text
  for (const span of node.templateSpans) {
    const part = stringValue(span.expression, constants)
    if (part === undefined) return undefined
    value += part + span.literal.text
  }
  return value
}

function routeCall(statement, app, constants) {
  const call = ts.isExpressionStatement(statement) ? statement.expression : null
  const target = call && ts.isCallExpression(call) ? call.expression : null
  if (!target || !ts.isPropertyAccessExpression(target)) return null
  if (!ts.isIdentifier(target.expression) || target.expression.text !== app)
    return null
  const name = target.name.text
  const args = call.arguments
  if (name === 'use') return useCall(args, statement, constants)
  const methods = routeMethods(name, args)
  if (!methods) return null
  const path = routePathInfo(args.at(-2), constants)
  if (!path) return null
  return {
    method: methods[0],
    otherMethods: methods.slice(1),
    ...path,
    handler: args.at(-1),
    statement,
  }
}

function useCall(args, statement, constants) {
  const [path, handler] = args
  if (
    args.length === 1 &&
    !ts.isStringLiteralLike(path) &&
    !ts.isSpreadElement(path)
  )
    return { method: 'use', handler: path, statement }
  const value = args.length === 2 && stringValue(path, constants)
  if (!value || ts.isSpreadElement(handler))
    return { problem: 'use requires one middleware and a static path' }
  if (value === '*')
    return { method: 'use', handler, statement, expression: path }
  const exact = !value.endsWith('/*')
  const directory = exact ? value : value.slice(0, -2) || '/'
  if (/[{}]/.test(directory))
    return { problem: 'middleware path has a parameter pattern: not split' }
  if (
    directory.includes('*') ||
    !directory.startsWith('/') ||
    directory.split('/').includes('..')
  )
    return { problem: 'unsupported middleware path' }
  return {
    method: 'use',
    handler,
    statement,
    expression: path,
    directory,
    usePath: value,
    exact,
  }
}

function pathsOverlap(left, right) {
  const a = left.split('/').filter(Boolean)
  const b = right.split('/').filter(Boolean)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i]
    const y = b[i]
    if (x === '*' || y === '*') return true
    if (!x || !y) return false
    if (x !== y && !x.startsWith(':') && !y.startsWith(':')) return false
  }
  return true
}

function covers(directory, path, childrenOnly = false) {
  const prefix = directory.split('/').filter(Boolean)
  const segments = path.split('/').filter(Boolean)
  if (segments.length < prefix.length + Number(childrenOnly)) return false
  return prefix.every(
    (part, i) =>
      part === segments[i] ||
      part.startsWith(':') ||
      segments[i].startsWith(':'),
  )
}

function routeMethods(name, args) {
  const multi = name === 'on'
  const methods = multi ? literalMethods(args[0]) : [name]
  if (!methods?.length || !METHODS.includes(methods[0])) return null
  if (args.length !== (multi ? 3 : 2)) return null
  return methods
}

function routePathInfo(expression, constants) {
  const value = stringValue(expression, constants)
  if (value === undefined) return null
  for (const match of value.matchAll(/:\w+\{/g)) {
    if (patternHasSlash(value, match.index + match[0].length))
      return { problem: 'a parameter pattern contains a slash: not split' }
  }
  return { ...parsePath(value), expression }
}

function literalMethods(node) {
  if (!node || !ts.isArrayLiteralExpression(node)) return null
  const methods = []
  for (const element of node.elements) {
    if (!ts.isStringLiteralLike(element)) return null
    const method = element.text.toLowerCase()
    if (!METHODS.includes(method) || methods.includes(method)) return null
    methods.push(method)
  }
  return methods
}

function declare(statement, names, groups, decls, problems) {
  const app = names.find((name) => groups.has(name))
  if (app) {
    const problem = appProblem(statement, app)
    if (problem) problems.push(problem)
    return
  }
  const exported = statement.modifiers?.some(
    (m) => m.kind === ts.SyntaxKind.ExportKeyword,
  )
  const entry = { names, statement, exported }
  for (const name of names) decls.set(name, entry)
}

function place(file, statement, route, routes, middlewares, problems) {
  let reason =
    route?.problem ?? 'not a route with a string path and one handler'
  if (route && !route.problem) {
    if (route.method !== 'use') return routes.push(route)
    const path = route.usePath ?? '*'
    const earlier = routes.find((other) => pathsOverlap(path, other.subpath))
    if (!earlier) return middlewares.push(route)
    reason = `use(${path}) comes after ${earlier.method.toUpperCase()} ${earlier.subpath} that it would also match: not a route split that preserves earlier routes`
  }
  const line = file.getLineAndCharacterOfPosition(statement.getStart()).line + 1
  problems.push(`line ${line}: ${reason}: ${statement.getText().slice(0, 60)}`)
}

/** The declarations, the routes, and what could not be placed. */
function middlewareTokens(handler, file) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    file.languageVariant,
    handler.getText(file),
  )
  const tokens = []
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken)
    tokens.push(scanner.getTokenText())
  return tokens.join(' ')
}

function placeRoute(file, statement, groups, constants, problems) {
  if (ts.isForOfStatement(statement))
    return placeLoop(file, statement, groups, constants, problems)
  const call = statement.expression
  const group = groups.get(call?.expression?.expression?.text)
  if (!group) {
    place(file, statement, null, [], [], problems)
    return
  }
  if (ts.isCallExpression(call) && call.expression.name?.text === 'onError') {
    if (
      group.onError ||
      call.arguments.length !== 1 ||
      !ts.isIdentifier(call.arguments[0])
    )
      problems.push(
        `${group.name}.onError requires one named handler registered once`,
      )
    else group.onError = call.arguments[0].text
    return
  }
  const { name, routes, middlewares } = group
  const route = routeCall(statement, name, constants)
  place(file, statement, route, routes, middlewares, problems)
}

function loopProblem(call, variable) {
  if (mentions(call.arguments.at(-1)).has(variable))
    return `handler references loop variable ${variable}`
  if (!mentions(call.arguments.at(-2)).has(variable))
    return `path does not use loop variable ${variable}`
}

function placeLoop(file, loop, groups, constants, problems) {
  const fail = (problem) => place(file, loop, { problem }, [], [], problems)
  const list = loop.initializer
  const body = ts.isBlock(loop.statement)
    ? loop.statement.statements
    : [loop.statement]
  const call = body[0]?.expression
  const target = call?.expression
  const group = groups.get(target?.expression?.text)
  if (
    loop.awaitModifier ||
    !ts.isVariableDeclarationList(list) ||
    !(list.flags & ts.NodeFlags.Const) ||
    list.declarations.length !== 1 ||
    !ts.isIdentifier(list.declarations[0].name)
  )
    return fail('expected one const loop variable')
  if (
    body.length !== 1 ||
    !group ||
    !ts.isExpressionStatement(body[0]) ||
    !ts.isCallExpression(call) ||
    !ts.isPropertyAccessExpression(target) ||
    !routeMethods(target.name.text, call.arguments)
  )
    return fail('expected one route statement in the loop')
  const variable = list.declarations[0].name.text
  const problem = loopProblem(call, variable)
  if (problem) return fail(problem)
  const values = arrayValue(loop.expression, constants)
  if (!values?.length) return fail('expected a non-empty constant string array')
  for (const value of values) {
    const scope = {
      get: (name) => (name === variable ? value : constants.get(name)),
    }
    const route = routeCall(body[0], group.name, scope)
    if (!route || route.problem)
      return fail(route?.problem ?? 'cannot evaluate loop route path')
    route.pathNames = [
      ...mentions(loop.expression),
      ...[...mentions(route.expression)].filter((name) => name !== variable),
    ]
    place(file, loop, route, group.routes, group.middlewares, problems)
  }
}

function collect(file, apps, constants) {
  const decls = new Map()
  const groups = new Map()
  const problems = []
  for (const { name, mount } of apps) {
    if (groups.has(name)) problems.push(`duplicate app: ${name}`)
    groups.set(name, { name, mount, routes: [], middlewares: [] })
  }
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) {
      // `import './setup'` brings in no name, so no route could say it needs it.
      if (!statement.importClause)
        problems.push(
          `${statement.moduleSpecifier.text} is imported for its effect: not moved`,
        )
      continue
    }
    if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause) &&
      statement.exportClause.elements.length === 1 &&
      groups.has(statement.exportClause.elements[0].propertyName?.text)
    )
      continue
    const names = declaredNames(statement)
    if (names) {
      collectStrings(statement, constants)
      declare(statement, names, groups, decls, problems)
    } else {
      placeRoute(file, statement, groups, constants, problems)
    }
  }
  return { decls, groups: [...groups.values()], problems }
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
function mutableStateProblems(entries) {
  return entries
    .filter(
      ({ statement }) =>
        ts.isVariableStatement(statement) &&
        !(statement.declarationList.flags & ts.NodeFlags.Const),
    )
    .map(({ names }) => `${names} is mutable module state: not moved`)
}

function classify(routes, decls, groups) {
  const multiple = groups.length > 1
  const needs = routes.map((route) => reach(decls, mentions(route.handler)))
  const pathNames = groups
    .flatMap((group) => [...group.routes, ...group.middlewares])
    .flatMap(
      (route) =>
        route.pathNames ??
        (route.expression ? [...mentions(route.expression)] : []),
    )
  const pathEntries = reach(decls, pathNames)
  const usedBy = new Map()
  for (const set of needs)
    for (const entry of set) usedBy.set(entry, (usedBy.get(entry) ?? 0) + 1)
  // One statement may declare several names; it is one entry.
  const entries = [...new Set(decls.values())]
  const exportedNames = entries
    .filter((e) => e.exported)
    .flatMap((e) => e.names)
  const handlers = groups.map((group) => group.onError).filter(Boolean)
  const publicEntries = reach(decls, [...exportedNames, ...handlers])
  return {
    needs,
    exportedNames,
    shared: entries.filter(
      (entry) =>
        publicEntries.has(entry) ||
        (usedBy.has(entry) &&
          (multiple || usedBy.get(entry) >= 2 || pathEntries.has(entry))),
    ),
    unused: entries.filter(
      (entry) =>
        !publicEntries.has(entry) &&
        !usedBy.has(entry) &&
        !pathEntries.has(entry),
    ),
  }
}

const byPosition = (a, b) => a.statement.pos - b.statement.pos

function importedErrorHandlers(groups, decls, imports, problems) {
  const importedHandlers = new Set()
  for (const { onError } of groups) {
    if (!onError || decls.has(onError)) continue
    if (imports.some((entry) => entry.local === onError))
      importedHandlers.add(onError)
    else problems.push(`unknown onError handler: ${onError}`)
  }
  return importedHandlers
}

function renderShared(context, entries) {
  const { file, imports, rewriteFrom, shared, importedHandlers } = context
  const body = entries.toSorted(byPosition).map(({ statement, exported }) => {
    const comments = leadingComments(file, statement)
    return `${comments ? comments + '\n' : ''}${exported ? '' : 'export '}${statement.getText()}`
  })
  const used = new Set(entries.flatMap((e) => [...mentions(e.statement)]))
  for (const name of importedHandlers) {
    used.add(name)
    body.push(`export { ${name} }`)
  }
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

function sharedModule(context, path) {
  const module = posix.relative(
    dirname(path),
    context.shared.replace(/\.tsx?$/, ''),
  )
  return module.startsWith('.') ? module : './' + module
}

function importFromShared(context, path, names) {
  if (!names.length) return []
  const target = sharedModule(context, path)
  return [`import { ${names.join(', ')} } from '${target}'`]
}

function renderConstraints(constraints) {
  if (!constraints?.size) return []
  const entries = Array.from(constraints, ([name, pattern]) => {
    const escaped = pattern.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
    return `${name}: '${escaped}'`
  })
  return [`export const constraints = { ${entries.join(', ')} }`, '']
}

function routeExports(context, path) {
  const lines = context.early ? ['export const early = true', ''] : []
  if (context.onError)
    lines.push(
      `export { ${context.onError} as onError } from '${sharedModule(context, path)}'`,
      '',
    )
  return lines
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
    ...routeExports(context, path),
    ...renderConstraints(route.constraints),
    `${comments ? comments + '\n' : ''}export default ${route.handler.getText()}`,
    '',
  ]
  return { path, text: lines.join('\n') }
}

function renderMethods(context, route, needed) {
  const first = renderRoute(context, route, needed)
  const module = posix.basename(first.path, context.ext)
  const names = route.constraints.size ? 'default, constraints' : 'default'
  const others = route.otherMethods.map((method) => ({
    path: routePath(context, { ...route, method }),
    text: [
      ...routeExports(context, first.path),
      `export { ${names} } from './${module}'`,
      '',
    ].join('\n'),
  }))
  return [first, ...others]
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
  const written = new Map()
  const clashes = []
  for (const { path } of files) {
    // A leaf and its directory index register the same method and path.
    const key = path.replace(/\/index(?=\.[^.\/]+\.tsx?$)/, '')
    const previous = written.get(key)
    if (previous === path)
      clashes.push(`two routes would be written to the same file: ${path}`)
    else if (previous)
      clashes.push(
        `two files would register the same route: ${previous} and ${path}`,
      )
    written.set(key, path)
  }
  return clashes
}

/**
 * Splits `source` (the text of `sourcePath`). `shared` is where declarations
 * that several routes use go; `outDir` is the routes directory. Returns the
 * files to write, and anything it could not place.
 */
function checkScope(directory, owners, groups, problems) {
  if (!directory || directory === '/')
    problems.push('Middleware mounted at / would apply to every request')
  const [first] = owners.keys()
  const exact = [...owners.values()].flat().some((m) => m.exact)
  for (const group of groups) {
    const paths = group.routes.map((route) =>
      fullPath(group.mount, route.subpath),
    )
    if (exact && paths.some((path) => covers(directory, path, true)))
      problems.push(
        `use only accepts the path ${directory} without /* when it has no child routes`,
      )
    if (!owners.has(group) && paths.some((path) => covers(directory, path)))
      problems.push(
        `different middleware at ${directory} for ${first.name} and ${group.name}`,
      )
  }
}

function middlewareScopes(groups) {
  const scopes = new Map()
  for (const group of groups) {
    for (const middleware of group.middlewares) {
      const path =
        fullPath(group.mount, middleware.directory ?? '/').replace(/\/$/, '') ||
        '/'
      if (!scopes.has(path)) scopes.set(path, new Map())
      const owners = scopes.get(path)
      if (!owners.has(group)) owners.set(group, [])
      owners.get(group).push(middleware)
    }
  }
  return scopes
}

function middlewareEntries(groups, file, problems) {
  const entries = []
  for (const [directory, owners] of middlewareScopes(groups)) {
    checkScope(directory, owners, groups, problems)
    const [[group, middlewares]] = owners
    const tokens = (list) =>
      JSON.stringify(list.map((m) => middlewareTokens(m.handler, file)))
    const expected = tokens(middlewares)
    for (const [other, list] of owners) {
      if (tokens(list) !== expected)
        problems.push(
          `different middleware at ${directory} for ${group.name} and ${other.name}`,
        )
    }
    entries.push({
      group,
      route: middlewareEntry(middlewares, file),
      middleware: true,
    })
  }
  return entries
}

function entriesFor(groups, file, problems) {
  const guards = middlewareEntries(groups, file, problems)
  return groups.flatMap((group) => {
    const { mount, routes } = group
    if (/:\w+\{/.test(mount))
      problems.push('the mount has a parameter pattern: not split')
    const entries = routes.map((route) => ({ group, route, middleware: false }))
    const middleware = guards.filter((entry) => entry.group === group)
    return groups.length === 1
      ? [...entries, ...middleware]
      : [...middleware, ...entries]
  })
}

function renderEntry(context, { group, route, middleware }, needs) {
  const local = { ...context, mount: group.mount, routes: group.routes }
  if (!middleware)
    return renderMethods({ ...local, onError: group.onError }, route, needs)
  const output = renderRoute({ ...local, early: false }, route, needs)
  return {
    path: output.path.replace(
      /_middleware\.use\.tsx?$/,
      `_middleware${context.ext}`,
    ),
    text: output.text,
  }
}

export function splitRoutes({
  source,
  sourcePath,
  app,
  mount,
  apps = [{ name: app, mount }],
  early = false,
  resolveImported,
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
  const imports = importedNames(file)
  const { decls, groups, problems } = collect(
    file,
    apps,
    stringBindings(imports, resolveImported),
  )
  const importedHandlers = importedErrorHandlers(
    groups,
    decls,
    imports,
    problems,
  )
  const entries = entriesFor(groups, file, problems)
  for (const { group, route } of entries) {
    const path = fullPath(group.mount, route.subpath)
    const { problem } = parsePath(path)
    if (problem) problems.push(`${path}: ${problem}`)
  }
  if (problems.length) return { files: [], problems }

  const {
    needs,
    shared: sharedEntries,
    unused,
    exportedNames,
  } = classify(
    entries.map((entry) => entry.route),
    decls,
    groups,
  )
  problems.push(...mutableStateProblems(sharedEntries))
  if (problems.length) return { files: [], problems }
  for (const entry of unused) problems.push(`${entry.names} is not used`)
  const context = {
    early,
    file,
    ext,
    outDir,
    shared,
    routes: groups.flatMap((group) => group.routes),
    imports,
    rewriteFrom: rewriter(sourcePath),
    importedHandlers,
    sharedNames: new Set(sharedEntries.flatMap((e) => e.names)),
  }
  const files = [
    ...(sharedEntries.length || importedHandlers.size
      ? [renderShared(context, sharedEntries)]
      : []),
    ...entries.flatMap((entry, i) => renderEntry(context, entry, needs[i])),
  ]
  // A clash would overwrite a route: write nothing.
  const clashes = [...fileClashes(files), ...indexProblems(entries)]
  if (clashes.length) return { files: [], problems: [...problems, ...clashes] }
  if (!exportedNames.length) return { files, problems }
  return {
    files,
    problems,
    moved: { from: sourcePath, to: shared, names: exportedNames },
  }
}

function middlewareEntry(middlewares, file) {
  const first = middlewares[0]
  const entry = {
    ...first,
    subpath: posix.join(first.directory ?? '/', '_middleware'),
  }
  if (middlewares.length === 1 && ts.isIdentifier(first.handler)) return entry

  // Restore the contextual typing that inline functions had in app.use().
  const expressions = middlewares.map(({ handler }) => handler.getText())
  const multiple = expressions.length > 1
  const value = multiple ? `[${expressions.join(', ')}]` : `(${expressions[0]})`
  const type = "import('hono').MiddlewareHandler<{ Bindings: Env }>"
  const typed = ts.createSourceFile(
    file.fileName,
    `${value} satisfies ${type}${multiple ? '[]' : ''}`,
    ts.ScriptTarget.Latest,
    true,
    file.scriptKind,
  )
  return { ...entry, handler: typed.statements[0].expression }
}
