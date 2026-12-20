// A codemod: split the routes that one file registers on a Hono app into one
// file per route under src/routes/ (see scripts/route-table.mjs).
//
//   node scripts/split-routes.mjs src/mutes/routes.ts \
//     --app muteForms --mount /mutes --shared src/mutes/shared-routes.ts
//
// It prints the plan. With --write it writes the files and formats them. It
// does not delete the source or change the code that mounts the app: do that
// by hand, then run scripts/route-table.mjs.
//
// A declaration that one route uses moves into that route's file. One that
// several routes use goes to the shared file, exported. Imports are kept only
// where something uses them, and rewritten for the new place.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { METHODS } from './route-table.mjs'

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

/** What each import brings in, one entry per local name. */
function importedNames(file) {
  const entries = []
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue
    const clause = statement.importClause
    if (!clause) continue
    const module = statement.moduleSpecifier.text
    const typeOnly = clause.isTypeOnly
    if (clause.name)
      entries.push({
        local: clause.name.text,
        module,
        kind: 'default',
        typeOnly,
      })
    const bindings = clause.namedBindings
    if (bindings && ts.isNamespaceImport(bindings))
      entries.push({
        local: bindings.name.text,
        module,
        kind: 'namespace',
        typeOnly,
      })
    if (bindings && ts.isNamedImports(bindings))
      for (const element of bindings.elements)
        entries.push({
          local: element.name.text,
          imported: (element.propertyName ?? element.name).text,
          module,
          kind: 'named',
          typeOnly: typeOnly || element.isTypeOnly,
        })
  }
  return entries
}

/** The import lines for the names that `used` contains. */
function renderImports(entries, used, rewrite) {
  const byModule = new Map()
  for (const entry of entries) {
    if (!used.has(entry.local)) continue
    const list = byModule.get(entry.module) ?? []
    list.push(entry)
    byModule.set(entry.module, list)
  }
  return [...byModule].map(([module, list]) => {
    const target = rewrite(module)
    const parts = []
    const def = list.find((e) => e.kind === 'default')
    const ns = list.find((e) => e.kind === 'namespace')
    const named = list.filter((e) => e.kind === 'named')
    if (def) parts.push(def.local)
    if (ns) parts.push(`* as ${ns.local}`)
    if (named.length)
      parts.push(
        `{ ${named
          .map((e) => {
            const name =
              e.imported === e.local ? e.local : `${e.imported} as ${e.local}`
            return e.typeOnly && !list.every((x) => x.typeOnly)
              ? `type ${name}`
              : name
          })
          .join(', ')} }`,
      )
    const whole = list.every((e) => e.typeOnly) ? 'import type' : 'import'
    return `${whole} ${parts.join(', ')} from '${target}'`
  })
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
  const problems = []
  const imports = importedNames(file)
  const decls = new Map()
  const routes = []
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) continue
    const names = declaredNames(statement)
    if (names) {
      const exported = statement.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      )
      if (names.includes(app)) {
        // Anything chained onto the app (.use, .route) would be lost.
        const init = ts.isVariableStatement(statement)
          ? statement.declarationList.declarations.find(
              (d) => ts.isIdentifier(d.name) && d.name.text === app,
            )?.initializer
          : undefined
        if (!init || !ts.isNewExpression(init))
          problems.push(`${app} is not created by \`new Hono()\`: not split`)
        continue
      }
      if (exported) problems.push(`${names.join(', ')} is exported: not moved`)
      const entry = { names, statement, exported: false }
      for (const name of names) decls.set(name, entry)
      continue
    }
    const call = ts.isExpressionStatement(statement) && statement.expression
    const target = call && ts.isCallExpression(call) && call.expression
    if (
      target &&
      ts.isPropertyAccessExpression(target) &&
      ts.isIdentifier(target.expression) &&
      target.expression.text === app &&
      METHODS.includes(target.name.text) &&
      ts.isStringLiteral(call.arguments[0] ?? statement) &&
      call.arguments.length === 2
    ) {
      routes.push({
        method: target.name.text,
        subpath: call.arguments[0].text,
        handler: call.arguments[1],
        statement,
      })
    } else
      problems.push(
        `line ${file.getLineAndCharacterOfPosition(statement.getStart()).line + 1}: not a route with a string path and one handler: ${statement.getText().slice(0, 60)}`,
      )
  }
  if (problems.length) return { files: [], problems }

  // Which declarations each route needs, through the ones they use.
  const reach = (names) => {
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
  const needs = routes.map((route) => reach(mentions(route.handler)))
  const usedBy = new Map()
  needs.forEach((set) => {
    for (const entry of set) usedBy.set(entry, (usedBy.get(entry) ?? 0) + 1)
  })
  // One statement may declare several names; it is one entry.
  const entries = [...new Set(decls.values())]
  const sharedEntries = entries.filter((entry) => (usedBy.get(entry) ?? 0) >= 2)
  const unused = entries.filter((e) => !usedBy.has(e))
  for (const entry of unused) problems.push(`${entry.names} is not used`)

  const sourceDir = dirname(sourcePath)
  const rewriteFrom = (fromFile) => (module) => {
    if (!module.startsWith('.')) return module
    const target = posix.join(sourceDir, module)
    const rel = posix.relative(dirname(fromFile), target)
    return rel.startsWith('.') ? rel : `./${rel}`
  }
  const files = []
  const sharedNames = new Set(sharedEntries.flatMap((e) => e.names))
  const dropExt = (path) => path.replace(/\.tsx?$/, '')

  if (sharedEntries.length) {
    const body = sharedEntries
      .toSorted((a, b) => a.statement.pos - b.statement.pos)
      .map(({ statement }) => {
        const comments = leadingComments(file, statement)
        const text = statement.getText()
        return `${comments ? comments + '\n' : ''}export ${text}`
      })
    const used = new Set(
      sharedEntries.flatMap((e) => [...mentions(e.statement)]),
    )
    files.push({
      path: shared,
      text: [
        ...renderImports(imports, used, rewriteFrom(shared)),
        '',
        body.join('\n\n'),
        '',
      ].join('\n'),
    })
  }

  routes.forEach((route, index) => {
    const hasChildren = routes.some(
      (other) =>
        other !== route &&
        fullPath(mount, other.subpath).startsWith(
          fullPath(mount, route.subpath) + '/',
        ),
    )
    const path = posix.join(
      outDir,
      fileOf(mount, route.subpath, route.method, ext, hasChildren),
    )
    const inline = [...needs[index]]
      .filter((entry) => !sharedNames.has(entry.names[0]))
      .toSorted((a, b) => a.statement.pos - b.statement.pos)
    const used = new Set(mentions(route.handler))
    for (const entry of inline)
      for (const name of mentions(entry.statement)) used.add(name)
    const fromShared = [...needs[index]]
      .filter((entry) => sharedNames.has(entry.names[0]))
      .flatMap((entry) => entry.names)
    const comments = leadingComments(file, route.statement)
    const sharedModule = posix.relative(dirname(path), dropExt(shared))
    const lines = [
      ...renderImports(imports, used, rewriteFrom(path)),
      ...(fromShared.length
        ? [
            `import { ${fromShared.join(', ')} } from '${sharedModule.startsWith('.') ? sharedModule : './' + sharedModule}'`,
          ]
        : []),
      '',
      ...inline.map((entry) => {
        const c = leadingComments(file, entry.statement)
        return `${c ? c + '\n' : ''}${entry.statement.getText()}\n`
      }),
      `${comments ? comments + '\n' : ''}export default ${route.handler.getText()}`,
      '',
    ]
    files.push({ path, text: lines.join('\n') })
  })
  const written = new Set()
  const clashes = []
  for (const { path } of files) {
    if (written.has(path))
      clashes.push(`two routes would be written to the same file: ${path}`)
    written.add(path)
  }
  // A clash would overwrite a route: write nothing.
  if (clashes.length) return { files: [], problems: [...problems, ...clashes] }
  return { files, problems }
}

function formatted(path, text) {
  return execFileSync(
    join(ROOT, 'node_modules/.bin/oxfmt'),
    [`--stdin-filepath=${path}`],
    { cwd: ROOT, input: text, encoding: 'utf8' },
  )
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const flag = (name) =>
    args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined
  const sourcePath = args[0]
  const result = splitRoutes({
    source: readFileSync(join(ROOT, sourcePath), 'utf8'),
    sourcePath,
    app: flag('app'),
    mount: flag('mount'),
    shared:
      flag('shared') ?? posix.join(dirname(sourcePath), 'shared-routes.ts'),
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
}
