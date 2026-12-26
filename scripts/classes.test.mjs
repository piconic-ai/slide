import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { RAW_TAGS, groupOf, isMarkup, rawByGroup } from './classes-query.mjs'
import { loadReport, run } from './classes.mjs'
import { filesBelow } from './route-table.mjs'

// Reading the files takes seconds under coverage, so the tests read them once.
let loaded
const reportOf = () => (loaded ??= loadReport())

/** The raw form elements of a .tsx file, counted by its syntax tree instead of by text. */
function rawBySyntax(path) {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const counts = {}
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source)
      if (RAW_TAGS.includes(tag)) counts[tag] = (counts[tag] ?? 0) + 1
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return counts
}

describe('node scripts/classes.mjs', { timeout: 60_000 }, () => {
  it('Given every .tsx file of src/ and components/, when raw elements are counted, then the text count matches the syntax tree count', () => {
    const files = ['src', 'components']
      .flatMap((dir) => filesBelow(dir).map((path) => `${dir}/${path}`))
      .filter((path) => isMarkup(path) && path.endsWith('.tsx'))
    expect(files.length).toBeGreaterThan(200)
    const byText = Object.fromEntries(
      files.map((path) => [path, reportOf().raw.get(path) ?? {}]),
    )
    const bySyntax = Object.fromEntries(
      files.map((path) => [path, rawBySyntax(path)]),
    )
    expect(byText).toEqual(bySyntax)
  })

  it('Given the repository, when the report is built, then the raw elements of the registry parts are apart from the pages', () => {
    const groups = rawByGroup(reportOf())
    expect([...groups.keys()]).toContain('components/ui')
    expect(groups.get('components/ui').button).toBeGreaterThan(0)
    for (const path of reportOf().raw.keys())
      expect(groupOf(path)).not.toBe('other')
  })

  it('Given the stylesheet sources, when the report is built, then a class of the page style is defined and UnoCSS output is not read', () => {
    const { defined } = reportOf()
    expect(defined.get('button-primary')).toContain('src/site/page-style.ts')
    for (const sources of defined.values())
      expect(sources.every((path) => !/uno|\.tsx$/.test(path))).toBe(true)
  })

  it('Given the repository, when --raw button is asked, then its total is the sum of the buttons of every file', () => {
    const total = [...reportOf().raw.values()].reduce(
      (sum, counts) => sum + (counts.button ?? 0),
      0,
    )
    expect(total).toBeGreaterThan(0)
    expect(run(['--raw', 'button'], reportOf())).toMatch(
      new RegExp(`^raw <button>: ${total} in `),
    )
  })

  it('Given no arguments, when run, then the totals and the table of raw elements are printed', () => {
    const text = run([], reportOf())
    expect(text).toMatch(/^classes {3}used \d+ \(once \d+\)/)
    expect(text).toMatch(/\ntotal {2,}\d+ {2,}\d+/)
  })

  it('Given a class, when it is asked by a part of its name, then its uses are printed', () => {
    expect(run(['.button-primary'], reportOf())).toMatch(
      /^button-primary: used \d+ times in \d+ files; defined in /,
    )
    expect(run(['button-prim'], reportOf())).toMatch(/^button-primary: /)
  })

  it('Given the lists, when run, then each has a title with the number of classes', () => {
    expect(run(['--undefined'], reportOf())).toMatch(
      /^used but not defined \(\d+\)/,
    )
    expect(run(['--unused'], reportOf())).toMatch(
      /^defined, and named nowhere \(\d+\)/,
    )
    expect(run(['--once'], reportOf())).toMatch(/^used once \(\d+\)/)
    expect(run(['--top', '3'], reportOf()).split('\n')).toHaveLength(4)
  })

  it('Given --help, when run, then the usage is printed without reading the files', () => {
    const text = run(['--help'])
    expect(text).toContain('node scripts/classes.mjs --raw')
    expect(text).not.toContain('//')
  })

  it('Given a wrong argument, when run, then it fails with a message', () => {
    expect(() => run(['--nope'], reportOf())).toThrow('unknown arguments')
    expect(() => run(['--raw', 'div'], reportOf())).toThrow('<tag> is one of')
    expect(() => run(['--top', 'x'], reportOf())).toThrow(
      '--top takes a number',
    )
    expect(() => run(['a', 'b'], reportOf())).toThrow('unknown arguments')
    expect(() => run(['no-such-class-here'], reportOf())).toThrow(
      'no class named',
    )
  })
})
