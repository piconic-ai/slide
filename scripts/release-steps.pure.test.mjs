import { expect, test } from 'vitest'
import { holdsNoPersonalData } from './discord-notice.mjs'
import {
  checkFailedNotice,
  parseBookmark,
  runRelease,
  shortCommit,
  stoppedNotice,
} from './release-steps.mjs'

const SHA = '0123456789abcdef0123456789abcdef01234567'
const ok = { state: 'ok', name: 'top page', detail: 'status 200' }
const bad = { state: 'failed', name: 'help', detail: 'status 503' }

const databaseId = '00000000-0000-4000-8000-000000000001'
const order = [
  'prepare',
  ['cf', 'd1', 'time-travel', 'get-bookmark', databaseId],
  ['cf', 'd1', 'migrations', 'apply', databaseId],
  'archive',
  ['deploy', 'service-assets'],
  ['deploy', 'production'],
  'check',
]

async function release({
  fails,
  throws,
  results = [ok],
  bookmark = 'bk-1',
} = {}) {
  const calls = []
  const logs = []
  const notices = []
  const record = (call, step) => {
    calls.push(call)
    if (throws === step) throw new Error('boom')
    return fails !== step
  }
  const outcome = await runRelease({
    prepare: () => record('prepare', 'prepare'),
    cf: (args) => ({
      code: record(['cf', ...args], args[1]) ? 0 : 1,
      stdout: JSON.stringify({ bookmark }),
    }),
    archive: () => record('archive', 'archive'),
    deploy: (mode) => record(['deploy', mode], mode),
    check: () => {
      calls.push('check')
      return results
    },
    tell: (notice) => notices.push(notice),
    log: (line) => logs.push(line),
    databaseId,
    commit: SHA,
  })
  return { outcome, calls, logs, notices }
}

test('REL-AC14: Given every step succeeds, When the release runs, Then it prepares, records, migrates, archives, deploys both Workers and checks in order', async () => {
  const { outcome, calls, notices } = await release()
  expect(outcome).toEqual({ ok: true, step: null })
  expect(calls).toEqual(order)
  expect(notices).toEqual([])
})

test('REL-AC14: Given the Time Travel position is noted, When the release runs, Then the bookmark is in the log before the migrations are applied', async () => {
  const { logs } = await release({ bookmark: 'bk-42' })
  const noted = logs.findIndex((line) => line.includes('bk-42'))
  const migrating = logs.findIndex((line) =>
    line.includes('apply the migrations'),
  )
  expect(noted).toBeGreaterThan(-1)
  expect(noted).toBeLessThan(migrating)
})

test.each([
  ['prepare', 'prepare', 1],
  ['time-travel', 'record', 2],
  ['migrations', 'migrate', 3],
  ['archive', 'deploy', 4],
  ['service-assets', 'deploy', 5],
  ['production', 'deploy', 6],
])(
  'REL-AC14: Given %s fails, When the release runs, Then it stops at %s and tells Discord once',
  async (fails, step, count) => {
    const { outcome, calls, notices } = await release({ fails })
    expect(outcome).toEqual({ ok: false, step })
    expect(calls).toEqual(order.slice(0, count))
    expect(notices).toEqual([stoppedNotice(step, SHA)])
  },
)

test.each([
  ['prepare', 'prepare', 1],
  ['archive', 'deploy', 4],
  ['service-assets', 'deploy', 5],
  ['production', 'deploy', 6],
])(
  'REL-AC14: Given %s throws, When the release runs, Then it stops at %s, logs the error and tells Discord once',
  async (throws, step, count) => {
    const { outcome, calls, logs, notices } = await release({ throws })
    expect(outcome).toEqual({ ok: false, step })
    expect(calls).toEqual(order.slice(0, count))
    expect(logs).toContain('error: boom')
    expect(notices).toEqual([stoppedNotice(step, SHA)])
  },
)

test('REL-AC14: Given the Time Travel answer holds no bookmark, When the release runs, Then it stops before touching the database', async () => {
  for (const bookmark of ['', null, 7]) {
    const { outcome, calls } = await release({ bookmark })
    expect(outcome).toEqual({ ok: false, step: 'record' })
    expect(calls).toEqual(order.slice(0, 2))
  }
})

test('REL-AC8: Given a check fails after the deploy, When the release runs, Then it fails at verify, names the failed item and tells Discord once', async () => {
  const { outcome, notices, logs } = await release({ results: [ok, bad] })
  expect(outcome).toEqual({ ok: false, step: 'verify' })
  expect(notices).toEqual([checkFailedNotice(['help'], SHA)])
  expect(logs.join('\n')).toContain('failed  help: status 503')
})

test('REL-AC8: Given a check only skipped, When the release runs, Then the release passes', async () => {
  const skipped = {
    state: 'skipped',
    name: 'public slide viewer',
    detail: 'no public slide',
  }
  const { outcome } = await release({ results: [ok, skipped] })
  expect(outcome.ok).toBe(true)
})

test('REL-AC7: Given a notice, When it is built, Then it names the step, the commit and the way to look, and holds no personal data', () => {
  expect(stoppedNotice('prepare', SHA)).toContain(
    '止まった段階: Worker の build と deploy の dry-run',
  )
  const stopped = stoppedNotice('migrate', SHA)
  expect(stopped).toContain('migration の適用')
  expect(stopped).toContain('0123456')
  expect(stopped).not.toContain(SHA)
  expect(holdsNoPersonalData(stopped)).toBe(true)
  const failed = checkFailedNotice(['help', 'login'], SHA)
  expect(failed).toContain('件数: 2 回')
  expect(failed).toContain('確認: help, login')
  expect(holdsNoPersonalData(failed)).toBe(true)
})

test.each([undefined, '', 'not-a-sha', 'ABCDEF1', '0123456; rm -rf /', 42])(
  'REL-AC7: Given the commit is %j, When it is named in a notice, Then it reads "unknown" and nothing of it is copied',
  (sha) => {
    expect(shortCommit(sha)).toBe('unknown')
    expect(stoppedNotice('deploy', sha)).toContain('版: unknown')
  },
)

test.each([
  ['{"bookmark":"00000001-00000002-0000"}', '00000001-00000002-0000'],
  ['{"bookmark":""}', null],
  ['{}', null],
  ['not json', null],
  ['', null],
  ['{"bookmark":5}', null],
])(
  'REL-AC14: Given the Time Travel answer %j, When the bookmark is read, Then it is %j',
  (text, expected) => {
    expect(parseBookmark(text)).toBe(expected)
  },
)
