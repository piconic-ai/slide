import { expect, test } from 'vitest'
import { LISTED_FROM, listedTimes, timesInLog } from './shard-times.mjs'

const line = (job, text) => `${job}\tUNKNOWN STEP\t2026-12-31T00:00:00Z ${text}`
const shard = 'Tests (non-pure shard 2/12)'

test('Given a log of CI, When it is read, Then the files of the shards have their seconds', () => {
  const log = [
    line(
      shard,
      '\u001b[32m✓\u001b[39m src/a.test.ts \u001b[2m(\u001b[22m3 tests\u001b[2m)\u001b[22m\u001b[33m 1500\u001b[2mms\u001b[22m\u001b[39m',
    ),
    line(
      shard,
      ' ^[[32m✓^[[39m src/b.browser.test.ts ^[[2m(^[[22m1 test | 2 skipped^[[2m)^[[22m 80^[[2mms^[[22m',
    ),
    line(shard, ' ✓ src/a.test.ts > a test of its own 1200ms'),
    line('Viewer on firefox', ' ✓ src/a.test.ts (3 tests) 9000ms'),
    line('Pure tests', ' ✓ src/c.pure.test.ts (3 tests) 9000ms'),
    '',
  ].join('\n')
  expect([...timesInLog(log)]).toEqual([
    ['src/a.test.ts', 1.5],
    ['src/b.browser.test.ts', 0.08],
  ])
})

test('Given a file whose quarantined tests ran again by themselves, When the log is read, Then the time of the whole file is kept', () => {
  const log = [
    line(shard, ' ✓ src/a.test.ts (30 tests) 42000ms'),
    line(shard, ' ✓ src/a.test.ts (30 tests | 29 skipped) 900ms'),
  ].join('\n')
  expect(timesInLog(log).get('src/a.test.ts')).toBe(42)
})

test('Given a log without test files, Then nothing is found', () => {
  expect(timesInLog('').size).toBe(0)
})

test('Given several runs, When the list is made, Then it holds the medians of the slow files by path', () => {
  const run = (b, a) =>
    new Map([
      ['b', b],
      ['a', a],
      ['fast', 1],
    ])
  expect(
    JSON.stringify(listedTimes([run(90, 20.4), run(30, 21), run(31, 400)])),
  ).toBe('{"a":21,"b":31}')
})

test('Given a file seen in only one run, Then it is listed from the limit on', () => {
  expect(
    listedTimes([
      new Map([
        ['at', LISTED_FROM],
        ['below', LISTED_FROM - 1],
      ]),
      new Map(),
    ]),
  ).toEqual({ at: LISTED_FROM })
})
