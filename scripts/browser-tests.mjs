import ts from 'typescript'

const RUNNERS = new Set(['it', 'test'])
// `it.each(table)` and friends return the function that declares the test;
// the declaration is the outer call, so the inner one is not counted.
const FACTORIES = new Set(['each', 'for', 'skipIf', 'runIf'])

function runnerMember(callee) {
  if (ts.isIdentifier(callee)) return RUNNERS.has(callee.text) ? '' : null
  if (!ts.isPropertyAccessExpression(callee)) return null
  const owner = runnerMember(callee.expression)
  return owner === null ? null : callee.name.text
}

function declares(call) {
  const member = runnerMember(call.expression)
  if (member !== null) return !FACTORIES.has(member)
  return (
    ts.isCallExpression(call.expression) &&
    FACTORIES.has(runnerMember(call.expression.expression) ?? '')
  )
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
  let count = 0
  const visit = (node) => {
    if (ts.isCallExpression(node) && declares(node)) count += 1
    ts.forEachChild(node, visit)
  }
  visit(file)
  return count
}
