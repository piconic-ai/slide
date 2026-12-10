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
  expect(failedTestIds(log)).toEqual([
    'src/a/b.browser.test.ts',
    'F2-AC3',
    'src/a/c.test.ts',
    'F2-AC4',
  ])
  expect(failedTestIds('')).toEqual([])
})

test('Given open and closed issues, When matching, Then complete identifiers in either field count', () => {
  const issues = [
    { title: 'F2-AC3', state: 'closed' },
    { title: 'test', body: 'src/a/c.test.ts' },
    { title: 'F2-AC30' },
  ]
  expect(matchIssue(issues, ['F2-AC3', 'src/a/c.test.ts'])).toEqual(
    issues.slice(0, 2),
  )
  expect(matchIssue(issues, ['F3-AC1'])).toEqual([])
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
