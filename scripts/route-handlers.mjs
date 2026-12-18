import ts from 'typescript'

const methods = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'all',
  'on',
])

function named(node, name) {
  return ts.isIdentifier(node) && node.text === name
}

function callsDefineHandler(node) {
  return ts.isCallExpression(node) && named(node.expression, 'defineHandler')
}

function definedHandler(node) {
  return (
    callsDefineHandler(node) ||
    (ts.isCallExpression(node) && callsDefineHandler(node.expression))
  )
}

function isApp(node, binding) {
  while (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression)
  ) {
    if (
      node.expression.name.text === 'createApp' &&
      node.arguments.length === 0
    )
      return true
    node = node.expression.expression
  }
  return (
    (ts.isNewExpression(node) && named(node.expression, 'Hono')) ||
    binding?.(node) === 'app'
  )
}

function bindingKind(node) {
  if (ts.isParameter(node)) {
    if (
      node.type &&
      ts.isTypeReferenceNode(node.type) &&
      named(node.type.typeName, 'Hono')
    )
      return 'app'
    return 'other'
  }
  const value = node.initializer
  if (!value) return 'other'
  if (isApp(value)) return 'app'
  if (node.parent.flags & ts.NodeFlags.Const && definedHandler(value))
    return 'handler'
  return 'other'
}

// Collect bindings before checking calls, including references inside functions
// declared before their handlers. Keep same-named parameters local.
function bindingsIn(file) {
  const scopes = new Map()
  function visit(node) {
    if (
      (ts.isParameter(node) || ts.isVariableDeclaration(node)) &&
      ts.isIdentifier(node.name)
    ) {
      const scope = ts.findAncestor(
        node.parent,
        (parent) =>
          ts.isBlock(parent) ||
          ts.isCatchClause(parent) ||
          (node.parent.flags & ts.NodeFlags.BlockScoped &&
            (ts.isForOfStatement(parent) ||
              ts.isForInStatement(parent) ||
              ts.isForStatement(parent))) ||
          ts.isFunctionLike(parent) ||
          ts.isSourceFile(parent),
      )
      if (!scopes.has(scope)) scopes.set(scope, new Map())
      scopes.get(scope).set(node.name.text, bindingKind(node))
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return (id) => {
    if (!ts.isIdentifier(id)) return
    const scope = ts.findAncestor(id.parent, (parent) =>
      scopes.get(parent)?.has(id.text),
    )
    return scopes.get(scope)?.get(id.text)
  }
}

function routeMethod(call, binding) {
  const access = call.expression
  if (!ts.isPropertyAccessExpression(access) || !methods.has(access.name.text))
    return
  if (isApp(access.expression, binding)) return access.name.text
}

function routeText(node) {
  return ts.isStringLiteral(node) ? node.text : node.getText()
}

// Hono registers `app.get(handler)` on the current path, so a lone argument
// or a leading function is a handler, not a path.
function hasPath(args) {
  const first = args[0]
  return (
    args.length > 1 &&
    !ts.isArrowFunction(first) &&
    !ts.isFunctionExpression(first) &&
    !definedHandler(first)
  )
}

function bareRegistration(call, binding) {
  const method = routeMethod(call, binding)
  const args = call.arguments
  if (!method || args.length === 0) return []
  if (method === 'on' && args.length < 3) return []
  const handler = args.at(-1)
  if (definedHandler(handler) || binding(handler) === 'handler') return []
  if (method !== 'on') {
    const path = hasPath(args) ? routeText(args[0]) : '(current path)'
    return [method.toUpperCase() + ' ' + path]
  }
  const path = routeText(args[1])
  const verbs = ts.isArrayLiteralExpression(args[0])
    ? args[0].elements
    : [args[0]]
  return verbs.map((verb) => routeText(verb).toUpperCase() + ' ' + path)
}

/** List registrations whose final argument is not defined with defineHandler. */
export function bareRoutes(source, fileName = 'routes.ts') {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  )
  const binding = bindingsIn(file)
  const routes = []
  function visit(node) {
    if (ts.isCallExpression(node))
      routes.push(...bareRegistration(node, binding))
    ts.forEachChild(node, visit)
  }
  visit(file)
  return routes.sort()
}
