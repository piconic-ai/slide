import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { componentId } from './components-query.mjs'
import { loadGraph, run } from './components.mjs'
import { filesBelow } from './route-table.mjs'

// Reading the graph takes seconds under coverage, so the tests read it once.
let loaded
const graphOf = () => (loaded ??= loadGraph())

describe('node scripts/components.mjs', { timeout: 60_000 }, () => {
  it('Given the repository, when the graph is loaded, then every component file is a node', () => {
    const graph = graphOf()
    const files = readdirSync('components', { recursive: true })
      .map((path) => `components/${path.replaceAll('\\', '/')}`)
      .filter((path) => componentId(path) !== null)
    expect(files.length).toBeGreaterThan(50)
    expect(
      [...graph.components.values()].map((node) => node.path).sort(),
    ).toEqual(files.sort())
  })

  it('Given every file of src/ that writes a plain import of a component, when the graph is loaded, then the file is an entry that lists it', () => {
    const graph = graphOf()
    const entries = new Map(
      [...graph.features.values()]
        .flatMap((feature) => feature.entries)
        .map((entry) => [entry.path, entry.components]),
    )
    const plain = /^import (?!type)[^']*? from '@\/components\/([\w/]+)'/gm
    let checked = 0
    for (const path of filesBelow('src')
      .map((name) => `src/${name}`)
      .filter(
        (name) => /\.tsx?$/.test(name) && !/\.(test|spec)\./.test(name),
      )) {
      for (const [statement, id] of readFileSync(path, 'utf8').matchAll(
        plain,
      )) {
        if (/\btype\b/.test(statement)) continue
        expect(entries.get(path), `${path} imports ${id}`).toContain(id)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(100)
  })

  it('Given a feature, when its tree is printed, then it starts with the file of src/ that imports the components', () => {
    expect(run(['mutes'], graphOf()).split('\n')[0]).toBe('src/mutes/pages.tsx')
  })

  it('Given no arguments, when the summary is printed, then there is a row for every feature the graph has', () => {
    const graph = graphOf()
    const rows = run([], graphOf())
      .split('\n')
      .filter((l) => /^\S+ +\d+ +\d+ +\d+ +\d+$/.test(l))
    expect(rows).toHaveLength(graph.features.size)
  })

  it('Given a component, when its uses are asked, then the importing files and the features that reach it are printed', () => {
    const text = run(['--uses', 'Notice'], graphOf())
    expect(text).toMatch(/^Notice {2}components\/Notice\.tsx/)
    expect(text).toMatch(/\nreached by \d+ features: /)
  })

  it('Given an unknown feature or component, or a bad flag, when asked, then an error says what to do', () => {
    expect(() => run(['no-such-feature'], graphOf())).toThrow(/no feature/)
    expect(() => run(['--uses', 'NoSuchComponent'], graphOf())).toThrow(
      /no component/,
    )
    expect(() => run(['--uses'])).toThrow(/takes one component/)
    expect(() => run(['--uses', 'Notice', '--shared'])).toThrow(/takes one/)
    expect(() => run(['--shared', '--bogus'])).toThrow(/unknown arguments/)
    expect(() => run(['--bogus'])).toThrow(/unknown arguments/)
  })

  it('Given --help, when it is run, then the header of the command is printed', () => {
    expect(run(['--help'])).toContain('node scripts/components.mjs <feature>')
  })
})
