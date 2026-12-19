import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { ENGINES, QUARANTINE } from './quarantine.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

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
      (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))
    )
      titles.push(first.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return titles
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

it('Given the quarantine list, when titles are compared, then no test is listed twice', () => {
  const keys = QUARANTINE.map((entry) => `${entry.file}\n${entry.test}`)
  expect(new Set(keys).size).toBe(keys.length)
})
