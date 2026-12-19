import { expect, it } from 'vitest'
import {
  excludePattern,
  includePattern,
  quarantinedFiles,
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

it('Given no entry for an engine, when patterns are built, then they are empty so the run is not filtered', () => {
  expect(excludePattern(entries, 'firefox')).toBe('')
  expect(includePattern(entries, 'firefox')).toBe('')
  expect(quarantinedFiles(entries, 'firefox')).toEqual([])
  expect(excludePattern([], 'chromium')).toBe('')
})

it('Given quarantined titles with regex characters, when the exclude pattern is used, then only those exact titles are left out', () => {
  const pattern = new RegExp(excludePattern(entries, 'webkit'))
  expect(pattern.test(entries[0].test)).toBe(false)
  expect(pattern.test('describe title ' + entries[1].test)).toBe(false)
  expect(
    pattern.test('F1-AC1: Given "1 / 100" (a decoy), When read. Then ok'),
  ).toBe(true)
  expect(pattern.test(entries[1].test + ' and more')).toBe(true)
  expect(pattern.test('F3-AC3: another test')).toBe(true)
})

it('Given an engine, when the include pattern is used, then only its quarantined tests run', () => {
  const pattern = new RegExp(includePattern(entries, 'chromium'))
  expect(pattern.test(entries[1].test)).toBe(true)
  expect(pattern.test(entries[0].test)).toBe(false)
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
