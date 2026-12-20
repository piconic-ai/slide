import { posix } from 'node:path'
import ts from 'typescript'

function withoutExtension(path) {
  return path.replace(/\.[cm]?[jt]sx?$/, '')
}

function modulePath(path) {
  return (
    withoutExtension(posix.resolve('/', path)).replace(/\/index$/, '') || '/'
  )
}

function relativeModule(dir, to) {
  const path = posix.relative(
    posix.resolve('/', dir),
    posix.resolve('/', withoutExtension(to)),
  )
  return path.startsWith('../') ? path : './' + path
}

function originalNames(bindings) {
  return bindings?.elements?.map((e) => (e.propertyName ?? e.name).text) ?? []
}

function isModuleCall(expression) {
  if (expression.kind === ts.SyntaxKind.ImportKeyword) return true
  return (
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'vi' &&
    ['mock', 'doMock', 'importActual'].includes(expression.name.text)
  )
}

function moduleReference(node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause
    const names = originalNames(clause?.namedBindings)
    if (clause?.name) names.unshift('default')
    return { literal: node.moduleSpecifier, names }
  }
  if (ts.isExportDeclaration(node)) {
    return {
      literal: node.moduleSpecifier,
      names: originalNames(node.exportClause),
    }
  }
  if (ts.isCallExpression(node) && isModuleCall(node.expression)) {
    return { literal: node.arguments[0], names: [] }
  }
}

export function rewriteImports({ text, filePath, moved }) {
  const file = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest)
  const dir = posix.dirname(filePath)
  const from = modulePath(moved.from)
  const to = relativeModule(dir, moved.to)
  const conflicts = []
  const parts = []
  let offset = 0

  function inspect(node, { literal, names }) {
    if (!literal || !ts.isStringLiteralLike(literal)) return
    if (!/^\.{1,2}(?:\/|$)/.test(literal.text)) return
    if (modulePath(posix.join(dir, literal.text)) !== from) return
    const missing = names.filter((name) => !moved.names.includes(name))
    if (missing.length) {
      const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
      conflicts.push({ line: line + 1, names: missing })
      return
    }
    parts.push(text.slice(offset, literal.getStart(file) + 1), to)
    offset = literal.end - 1
  }

  function visit(node) {
    const reference = moduleReference(node)
    if (reference) inspect(node, reference)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { text: parts.join('') + text.slice(offset), conflicts }
}
