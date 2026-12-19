import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { ENGINES, QUARANTINE } from './quarantine.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Titles of the tests declared with `it` or `test` (and their modifiers)
 * whose title is a plain string. A title with a format placeholder, or the
 * first argument of `describe` or another call, never names a single test.
 */
function testTitles(path) {
  const file = ts.createSourceFile(
    path,
    readFileSync(join(ROOT, path), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  const titles = []
  const visit = (node) => {
    const first = ts.isCallExpression(node) ? node.arguments[0] : undefined
    if (
      first &&
      /^(?:it|test)(?:\.(?:skip|only|concurrent|fails|sequential))*$/.test(
        node.expression.getText(file),
      ) &&
      (ts.isStringLiteral(first) ||
        ts.isNoSubstitutionTemplateLiteral(first)) &&
      !/%[sdifjoO#%]|\$\w/.test(first.text)
    )
      titles.push(first.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return titles
}

function testFiles() {
  return ['src', 'components', 'scripts', 'watcher']
    .flatMap((dir) =>
      readdirSync(join(ROOT, dir), { recursive: true }).map(
        (file) => dir + '/' + file.replaceAll('\\', '/'),
      ),
    )
    .filter((path) => /\.(?:test|spec)\.(?:[jt]sx?|[mc][jt]s)$/.test(path))
    .filter((path) => !path.includes('/node_modules/'))
}

it('Given the quarantine list, when each entry is read, then it names an existing test, known engines and an issue', () => {
  for (const entry of QUARANTINE) {
    expect(testTitles(entry.file), entry.file).toContain(entry.test)
    expect(entry.engines.length, entry.test).toBeGreaterThan(0)
    for (const engine of entry.engines) expect(ENGINES).toContain(engine)
    expect(Number.isInteger(entry.issue) && entry.issue > 0, entry.test).toBe(
      true,
    )
  }
})

it('Given the test tree, when quarantined titles are looked up, then no other test has the same title or ends with it', () => {
  // Vitest matches the name pattern without the file path, and describe
  // titles may come before the title, so such a test would be left out too.
  const clashes = testFiles().flatMap((path) =>
    testTitles(path).flatMap((title) =>
      QUARANTINE.filter(
        (entry) =>
          (title === entry.test && path !== entry.file) ||
          title.endsWith(' ' + entry.test),
      ).map((entry) => `${path}: ${title}`),
    ),
  )
  expect(clashes).toEqual([])
})

it('Given the quarantine list, when titles are compared, then no test is listed twice', () => {
  const keys = QUARANTINE.map((entry) => `${entry.file}\n${entry.test}`)
  expect(new Set(keys).size).toBe(keys.length)
})
