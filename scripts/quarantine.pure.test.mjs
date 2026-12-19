import { expect, it } from 'vitest'
import {
  excludePattern,
  includePattern,
  quarantinedFiles,
  quarantinedIssues,
} from './quarantine.mjs'

const entries = [
  {
    file: 'src/b.browser.test.ts',
    test: 'F1-AC1: Given "1 / 100" (a decoy), When read. Then ok?',
    engines: ['webkit'],
    issue: 1,
  },
  {
    file: 'src/a.browser.test.ts',
    test: 'F2-AC2: Given a page, Then [it] loads',
    engines: ['chromium', 'webkit'],
    issue: 2,
  },
]
// Vitest's full name: the describe titles, then the title.
const full = (entry, describe = '') =>
  [describe, entry.test].filter(Boolean).join(' ')

it('Given no entry for an engine, when patterns are built, then they are empty so the run is not filtered', () => {
  expect(excludePattern(entries, 'firefox')).toBe('')
  expect(includePattern(entries, 'firefox')).toBe('')
  expect(quarantinedFiles(entries, 'firefox')).toEqual([])
  expect(excludePattern([], 'chromium')).toBe('')
})

it('Given quarantined titles with regex characters, when the exclude pattern is used, then only those titles are left out', () => {
  const pattern = new RegExp(excludePattern(entries, 'webkit'))
  expect(pattern.test(full(entries[0]))).toBe(false)
  expect(pattern.test(full(entries[1], 'a describe'))).toBe(false)
  expect(
    pattern.test('F1-AC1: Given "1 / 100" (a decoy), When read. Then ok'),
  ).toBe(true)
  expect(pattern.test(full(entries[1]) + ' and more')).toBe(true)
  expect(pattern.test('F3-AC3: another test')).toBe(true)
})

it('Given an engine, when the include pattern is used, then only its quarantined tests run', () => {
  const pattern = new RegExp(includePattern(entries, 'chromium'))
  expect(pattern.test(full(entries[1]))).toBe(true)
  expect(pattern.test(full(entries[0]))).toBe(false)
  expect(pattern.test('F3-AC3: another test')).toBe(false)
})

it('Given entries over several files, when files are listed, then each file appears once, sorted, for its engines only', () => {
  expect(quarantinedFiles(entries, 'webkit')).toEqual([
    'src/a.browser.test.ts',
    'src/b.browser.test.ts',
  ])
  expect(quarantinedFiles(entries, 'chromium')).toEqual([
    'src/a.browser.test.ts',
  ])
})

it('Given the list, when its issues are read, then each issue appears once', () => {
  expect(quarantinedIssues([...entries, entries[0]])).toEqual(new Set([1, 2]))
  expect(quarantinedIssues([])).toEqual(new Set())
})
