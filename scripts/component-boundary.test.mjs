import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, test } from 'vitest'
import { isServerComponent } from './layers.mjs'
import { filesBelow } from './route-table.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

function memberName(node) {
  if (ts.isIdentifier(node)) return node.text
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteral(node.argumentExpression)
  )
    return node.argumentExpression.text
}

function registrations(path, source) {
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const failures = []
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      memberName(node.expression) === 'define' &&
      node.expression.expression &&
      memberName(node.expression.expression) === 'customElements'
    ) {
      const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree))
      failures.push(
        path +
          ':' +
          (line + 1) +
          ' — implement this UI in components/ as a BarefootJS client component.',
      )
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return failures
}

test('Given a registration and a comment mentioning the same API, when checking source, then only the registration is reported', () => {
  const findings = registrations(
    'picker.ts',
    [
      '// window.customElements.define("picker", Picker)',
      'window.customElements.define("picker", Picker)',
    ].join('\n'),
  )
  expect(findings).toEqual([expect.stringContaining('picker.ts:2')])
})

test('Given application sources, when a UI component is added, then the application does not register a handwritten Custom Element', () => {
  // Git excludes generated bundles and includes new, untracked sources during development.
  const paths = execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      'components',
      'src',
      'public',
    ],
    { cwd: root, encoding: 'utf8' },
  ).split('\0')
  const failures = []
  for (const path of paths) {
    if (!/\.[cm]?[jt]sx?$/.test(path) || /\.(test|spec)\./.test(path)) continue
    const file = join(root, path)
    if (!existsSync(file)) continue
    const source = readFileSync(file, 'utf8')
    if (source.includes('customElements'))
      failures.push(...registrations(path, source))
  }
  expect(failures).toEqual([])
})

/**
 * The components a .tsx file makes: the functions of its top level, written
 * either way, whose names begin with a capital letter.
 */
function componentsOf(path, source) {
  const tree = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const declared = tree.statements.flatMap((one) =>
    ts.isVariableStatement(one) ? one.declarationList.declarations : [one],
  )
  const isFunction = (one) =>
    ts.isFunctionDeclaration(one) ||
    (ts.isVariableDeclaration(one) &&
      one.initializer !== undefined &&
      (ts.isArrowFunction(one.initializer) ||
        ts.isFunctionExpression(one.initializer)))
  return {
    kind: isServerComponent(path, tree) ? 'server' : 'client',
    names: declared
      .filter(isFunction)
      .map((one) => one.name?.text ?? '')
      .filter((name) => /^[A-Z]/.test(name)),
  }
}

test.each([
  ["'use client'\nexport function Card() {}", 'client', ['Card']],
  ["/* a note */\n'use client'\nexport function Card() {}", 'client', ['Card']],
  ['export const Card = () => <p />', 'server', ['Card']],
  ['const Card = function () { return <p /> }', 'server', ['Card']],
  ['function price() {}\nexport const LIMIT = 3', 'server', []],
])(
  'Given a part written as %j, when it is read, then it is a %s part that makes %j',
  (source, kind, names) => {
    expect(componentsOf('components/Part.tsx', source)).toEqual({ kind, names })
  },
)

test('Given the parts of components/, when their names are listed, then a part without a script never has the name of one with a script', () => {
  // The browser looks for a part to start by its name. It would start the one
  // the server wrote as the other, with none of its props.
  const names = { client: new Set(), server: new Set() }
  for (const file of filesBelow('components')) {
    if (!file.endsWith('.tsx') || file.includes('.test.')) continue
    const path = join('components', file)
    const part = componentsOf(path, readFileSync(join(root, path), 'utf8'))
    for (const name of part.names) names[part.kind].add(name)
  }
  expect(names.client.size).toBeGreaterThan(20)
  expect(names.server.size).toBeGreaterThan(20)
  expect([...names.server].filter((name) => names.client.has(name))).toEqual([])
})
