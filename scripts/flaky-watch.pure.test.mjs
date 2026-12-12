import { expect, test } from 'vitest'
import {
  candidateAttempts,
  failedTestIds,
  isQuiet,
  lastReproduction,
  marker,
  matchIssue,
} from './flaky-watch.mjs'

test('Given failed and passing tests, When reading the log, Then only failed identifiers are retained', () => {
  const log =
    '✓ src/a/pass.test.ts F1-AC1\n FAIL  src/a/b.browser.test.ts > F2-AC3\n FAIL src/a/c.test.ts > F2-AC4'
  expect(failedTestIds(log)).toEqual(['F2-AC3', 'F2-AC4'])
  expect(failedTestIds('')).toEqual([])
})

test('Given a FAIL line without an id, When reading the log, Then the file stands for the test', () => {
  expect(
    failedTestIds(' FAIL  src/a/b.browser.test.ts > a test with no id'),
  ).toEqual(['src/a/b.browser.test.ts'])
})

test('Given a log whose colour codes are kept as ^[, When reading it, Then the id is still found', () => {
  const log =
    '^[[41m^[[1m FAIL ^[[22m^[[49m src/uploads/new-author.test.ts^[[2m > ^[[22mF42-AC33: timeout'
  expect(failedTestIds(log)).toEqual(['F42-AC33'])
})

test('Given a failure of one test, When an issue names only another test of the same file, Then it does not match', () => {
  const ids = failedTestIds(
    ' FAIL  src/uploads/new-author.test.ts > F42-AC33: timeout',
  )
  expect(
    matchIssue(
      [{ title: 'flaky: F42-AC17', body: 'src/uploads/new-author.test.ts' }],
      ids,
    ),
  ).toEqual([])
})

test('Given open and closed issues, When matching, Then complete identifiers in either field count', () => {
  const issues = [
    { number: 1, title: 'F2-AC3', state: 'closed' },
    { number: 2, title: 'test', body: 'src/a/c.test.ts', state: 'open' },
    { number: 3, title: 'F2-AC30', state: 'open' },
  ]
  expect(matchIssue(issues, ['F2-AC3', 'src/a/c.test.ts'])).toEqual(
    issues.slice(0, 2),
  )
  expect(matchIssue(issues, ['F3-AC1'])).toEqual([])
})

test('Given several closed issues naming a failed test, When matching, Then only the newest is chosen', () => {
  const issues = [
    { number: 638, title: 'flaky: F37-AC8', state: 'closed' },
    { number: 1221, title: 'flaky: F37-AC8 and F37-AC9', state: 'closed' },
    { number: 645, title: 'flaky: F37-AC9', state: 'closed' },
  ]
  expect(matchIssue(issues, ['F37-AC8', 'F37-AC9'])).toEqual([issues[1]])
})

test('Given an open issue and a newer closed one naming a failed test, When matching, Then the open one is chosen', () => {
  const issues = [
    { number: 10, title: 'flaky: F1-AC1', state: 'open' },
    { number: 20, title: 'flaky: F1-AC1', state: 'closed' },
  ]
  expect(matchIssue(issues, ['F1-AC1'])).toEqual([issues[0]])
})

test('Given two failed tests named by different issues, When matching, Then each test keeps its own issue', () => {
  const issues = [
    { number: 1, title: 'flaky: F1-AC1', state: 'closed' },
    { number: 2, title: 'flaky: F1-AC2', state: 'closed' },
  ]
  expect(matchIssue(issues, ['F1-AC1', 'F1-AC2'])).toEqual(issues)
})

test('Given a seven-day limit, When checking elapsed time, Then exactly seven days qualifies', () => {
  const start = '2026-12-01T00:00:00Z'
  expect(isQuiet(start, '2026-12-07T23:00:00Z', 7)).toBe(false)
  expect(isQuiet(start, '2026-12-08T00:00:00Z', 7)).toBe(true)
})

test('Given issue comments, When finding the last reproduction, Then only marked comments advance the clock', () => {
  const issue = { created_at: '2026-12-01' }
  const ordinary = { body: 'hello', created_at: '2026-12-05' }
  expect(lastReproduction(issue, [ordinary])).toBe(issue.created_at)
  expect(
    lastReproduction(issue, [
      { body: marker, created_at: '2026-12-04' },
      ordinary,
      { body: marker, created_at: '2026-12-03' },
    ]),
  ).toBe('2026-12-04')
})

test('Given completed attempts, When selecting logs, Then only main failures and earlier attempts of a passing PR qualify', () => {
  const run = {
    run_attempt: 3,
    event: 'push',
    head_branch: 'main',
    conclusion: 'failure',
  }
  expect(candidateAttempts(run)).toEqual([3])
  expect(candidateAttempts({ ...run, head_branch: 'topic' })).toEqual([])
  expect(candidateAttempts({ ...run, event: 'pull_request' })).toEqual([])
  expect(
    candidateAttempts({ ...run, event: 'pull_request', conclusion: 'success' }),
  ).toEqual([1, 2])
})
