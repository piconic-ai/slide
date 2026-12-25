import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, test } from 'vitest'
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

/** The names of the components a .tsx file makes: functions that begin with a capital letter. */
function componentNames(path, source) {
  const tree = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  return tree.statements
    .filter((one) => ts.isFunctionDeclaration(one) && one.name)
    .map((one) => one.name.text)
    .filter((name) => /^[A-Z]/.test(name))
}

test('Given the parts of components/, when their names are listed, then a part without a script never has the name of one with a script', () => {
  // The browser looks for a part to start by its name. It would start the one
  // the server wrote as the other, with none of its props.
  const names = { client: new Set(), server: new Set() }
  for (const file of filesBelow('components')) {
    if (!file.endsWith('.tsx') || file.includes('.test.')) continue
    const source = readFileSync(join(root, 'components', file), 'utf8')
    const kind = /^\s*['"]use client['"]/.test(source) ? 'client' : 'server'
    for (const name of componentNames(file, source)) names[kind].add(name)
  }
  expect(names.client.size).toBeGreaterThan(20)
  expect(names.server.size).toBeGreaterThan(20)
  expect([...names.server].filter((name) => names.client.has(name))).toEqual([])
})
