import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, test } from 'vitest'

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
