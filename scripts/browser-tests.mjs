import ts from 'typescript'

// `it.each(table)`, `test.extend(fixtures)` and the like return a function
// that declares tests; the declaration is the call of that function, so the
// factory call itself is not counted.
const FACTORIES = new Set(['each', 'for', 'skipIf', 'runIf', 'extend'])

function lastMember(callee) {
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : null
}

/** Whether an expression evaluates to a function that declares a test. */
function isRunner(node, runners) {
  if (ts.isIdentifier(node)) return runners.has(node.text)
  if (ts.isPropertyAccessExpression(node))
    return isRunner(node.expression, runners)
  if (ts.isCallExpression(node))
    return (
      FACTORIES.has(lastMember(node.expression) ?? '') &&
      isRunner(node.expression, runners)
    )
  if (ts.isTaggedTemplateExpression(node))
    return (
      FACTORIES.has(lastMember(node.tag) ?? '') && isRunner(node.tag, runners)
    )
  return false
}

function declares(call, runners) {
  return (
    !FACTORIES.has(lastMember(call.expression) ?? '') &&
    isRunner(call.expression, runners)
  )
}

/**
 * Names bound to a runner anywhere in the file, such as
 * `import { test as browserTest } from 'vitest'`,
 * `const chromiumOnly = test.skipIf(...)` or `const t = test.extend({...})`.
 * Repeated until no new name appears, so an alias of an alias is found.
 */
function runnerNames(file) {
  const runners = new Set(['it', 'test'])
  // `import { test as browserTest } from 'vitest'` names a runner too.
  for (const statement of file.statements) {
    const bindings = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : undefined
    if (
      !bindings ||
      !ts.isNamedImports(bindings) ||
      statement.moduleSpecifier.text !== 'vitest'
    )
      continue
    for (const element of bindings.elements)
      if (['it', 'test'].includes((element.propertyName ?? element.name).text))
        runners.add(element.name.text)
  }
  for (let grew = true; grew;) {
    grew = false
    const visit = (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        !runners.has(node.name.text) &&
        isRunner(node.initializer, runners)
      ) {
        runners.add(node.name.text)
        grew = true
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return runners
}

/** The number of test declarations (`it`, `test` and their variants) in a source. */
export function testDeclarations(source, fileName = 'file.ts') {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const runners = runnerNames(file)
  let count = 0
  const visit = (node) => {
    if (ts.isCallExpression(node) && declares(node, runners)) count += 1
    ts.forEachChild(node, visit)
  }
  visit(file)
  return count
}
