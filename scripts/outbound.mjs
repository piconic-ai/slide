// What a source file sends over the network by itself: calls to the global
// fetch, a remote key set (jose fetches it) and raw TCP sockets. Read with the
// TypeScript parser, so a method or a binding that happens to be named fetch
// (env.ASSETS.fetch, `async fetch(request)` of an entrypoint) is not a request.
// See docs/dev/outbound-requests.md. Pure: no file system, no globals.
import ts from 'typescript'

const GLOBAL_SCOPES = new Set(['globalThis', 'self', 'window'])
const SOCKETS = 'cloudflare:sockets'

function parse(path, source) {
  return ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('sx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
}

/** A top-level `function fetch` makes a bare `fetch(...)` call that function. */
function declaresOwnFetch(file) {
  return file.statements.some(
    (statement) =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === 'fetch',
  )
}

/** `globalThis.fetch`, `self.fetch` or `window.fetch`, called or passed on. */
function isGlobalFetchReference(node) {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === 'fetch' &&
    ts.isIdentifier(node.expression) &&
    GLOBAL_SCOPES.has(node.expression.text)
  )
}

function calledName(node) {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression)
    ? node.expression.text
    : null
}

/** Where an identifier names a declaration or a member, not a value. */
const NAMING = new Set([
  ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.MethodSignature,
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.Parameter,
  ts.SyntaxKind.VariableDeclaration,
])

/**
 * The global fetch read as a value: called (`fetch(url)`) or passed on
 * (`send = fetch`, `{ fetch }`). `typeof fetch` in a type is not a request.
 */
function isFetchValue(node) {
  if (!ts.isIdentifier(node) || node.text !== 'fetch') return false
  const parent = node.parent
  if (ts.isTypeQueryNode(parent)) return false
  return !(NAMING.has(parent.kind) && parent.name === node)
}

function importsSockets(node) {
  const specifier =
    (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
    node.moduleSpecifier
  if (specifier && ts.isStringLiteral(specifier))
    return specifier.text === SOCKETS
  // import('cloudflare:sockets')
  return (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword &&
    node.arguments.length > 0 &&
    ts.isStringLiteral(node.arguments[0]) &&
    node.arguments[0].text === SOCKETS
  )
}

/**
 * The kinds of request the file makes, sorted: 'fetch', 'remote-keys',
 * 'sockets'. Empty when it makes none of its own.
 */
export function outboundUses(path, source) {
  const file = parse(path, source)
  const ownFetch = declaresOwnFetch(file)
  const found = new Set()
  function visit(node) {
    if ((isFetchValue(node) && !ownFetch) || isGlobalFetchReference(node))
      found.add('fetch')
    if (calledName(node) === 'createRemoteJWKSet') found.add('remote-keys')
    if (importsSockets(node)) found.add('sockets')
    ts.forEachChild(node, visit)
  }
  visit(file)
  return [...found].sort()
}
