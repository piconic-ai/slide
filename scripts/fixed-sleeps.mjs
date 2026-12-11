import ts from 'typescript'

function isTimer(name) {
  if (ts.isIdentifier(name)) return name.text === 'setTimeout'
  return (
    ts.isPropertyAccessExpression(name) &&
    ts.isIdentifier(name.expression) &&
    ['window', 'globalThis'].includes(name.expression.text) &&
    name.name.text === 'setTimeout'
  )
}

function callsResolver(callback, resolver) {
  if (ts.isIdentifier(callback)) return callback.text === resolver
  return (
    ts.isArrowFunction(callback) &&
    callback.parameters.length === 0 &&
    ts.isCallExpression(callback.body) &&
    callback.body.arguments.length === 0 &&
    ts.isIdentifier(callback.body.expression) &&
    callback.body.expression.text === resolver
  )
}

function timerCount(node, resolver) {
  if (ts.isFunctionLike(node)) return 0
  if (
    ts.isCallExpression(node) &&
    isTimer(node.expression) &&
    node.arguments.length === 2 &&
    callsResolver(node.arguments[0], resolver)
  )
    return 1
  let count = 0
  ts.forEachChild(node, (child) => {
    count += timerCount(child, resolver)
  })
  return count
}

function executorSleeps(node) {
  if (!ts.isIdentifier(node.expression) || node.expression.text !== 'Promise')
    return 0
  const executor = node.arguments?.[0]
  if (
    !executor ||
    !(ts.isArrowFunction(executor) || ts.isFunctionExpression(executor))
  )
    return 0
  const resolver = executor.parameters[0]?.name
  return resolver && ts.isIdentifier(resolver)
    ? timerCount(executor.body, resolver.text)
    : 0
}

function timerImports(file) {
  const names = new Set()
  for (const statement of file.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !['timers/promises', 'node:timers/promises'].includes(
        statement.moduleSpecifier.text,
      )
    )
      continue
    const bindings = statement.importClause?.namedBindings
    if (!bindings || !ts.isNamedImports(bindings)) continue
    for (const item of bindings.elements) {
      if ((item.propertyName ?? item.name).text === 'setTimeout')
        names.add(item.name.text)
    }
  }
  return names
}

// A `.ts` generic arrow such as `async <T>() =>` is JSX in TSX mode, and the
// rest of the file would then be misparsed, so parse by the file's extension.
function scriptKind(path) {
  return /\.[jt]sx$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
}

function promiseSleeps(source, path) {
  if (!source.includes('setTimeout')) return 0
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    false,
    scriptKind(path),
  )
  const imports = timerImports(file)
  let count = 0
  function visit(node) {
    if (ts.isNewExpression(node)) count += executorSleeps(node)
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      imports.has(node.expression.text)
    )
      count++
    if (ts.isStringLiteralLike(node) && node.text.includes('Promise'))
      count += promiseSleeps(node.text, 'script.js')
    ts.forEachChild(node, visit)
  }
  visit(file)
  return count
}

/** How many fixed sleeps a test source at `path` contains. */
export function fixedSleeps(source, path = 'test.ts') {
  // Keep quoted source (including route globs and page scripts) intact.
  const tokens =
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g
  const code = source.replace(tokens, (token) =>
    token.startsWith('/') ? ' ' : token,
  )
  const waits = /\bwaitForTimeout\s*\(/g
  return [...code.matchAll(waits)].length + promiseSleeps(source, path)
}
