import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ADDRESS_COLUMNS } from '../src/privacy/email-exposure.ts'
import { tablesToLeave } from './db-export-plan.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const DATABASE_ID = '8461532c-0fca-4eea-9513-d0ff800c0385'
const { CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ...env } = process.env
let dir
let state
let output

function run(file, args, cwd, environment = env) {
  return new Promise((done) => {
    execFile(file, args, { cwd, env: environment }, (error, stdout, stderr) =>
      done({ code: error ? error.code : 0, stdout, stderr }),
    )
  })
}

// Any fetch in the remote script fails the test before a request leaves the process.
const guard =
  'data:text/javascript,' +
  encodeURIComponent('globalThis.fetch = () => process.exit(99)')
const remote = (args, extraEnv = {}) =>
  run(
    process.execPath,
    ['--import', guard, join(ROOT, 'scripts/db-export-remote.mjs'), ...args],
    dir,
    { ...env, SLIDE_PERSIST_TO: state, ...extraEnv },
  )

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'slide-remote-export-'))
  state = join(dir, 'state')
  output = join(dir, 'copy.sql')
  const migrated = await run(
    join(ROOT, 'node_modules/.bin/cf'),
    [
      'd1',
      'migrations',
      'apply',
      DATABASE_ID,
      '--local',
      '--persist-to',
      state,
    ],
    ROOT,
  )
  expect(migrated.code, migrated.stderr).toBe(0)
}, 120000)

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

it('Given a migrated schema, When previewing, Then the planned request selects exactly the local list and omits address tables', async () => {
  const listed = await run(
    process.execPath,
    [
      join(ROOT, 'scripts/db-export-without-email.mjs'),
      '--list',
      '--persist-to',
      state,
    ],
    dir,
  )
  expect(listed.code, listed.stderr).toBe(0)
  const tables = listed.stdout.trim().split(/\r?\n/)
  const result = await remote([
    '--persist-to',
    state,
    '--output',
    output,
    '--dry-run',
  ])
  expect(result.code, result.stderr).toBe(0)
  const plan = JSON.parse(result.stdout)
  expect(plan).toMatchObject({ method: 'POST', output })
  expect(plan.body).toEqual({
    output_format: 'polling',
    dump_options: { tables },
  })
  for (const excluded of tablesToLeave(ADDRESS_COLUMNS))
    expect(plan.body.dump_options.tables).not.toContain(excluded)
  expect(existsSync(output)).toBe(false)
}, 60000)

it('Given no token or account, When previewing, Then the URL names the configured database', async () => {
  const result = await remote(['--output', output, '--dry-run'])
  expect(result.code, result.stderr).toBe(0)
  expect(JSON.parse(result.stdout).url).toBe(
    `https://api.cloudflare.com/client/v4/accounts/<CLOUDFLARE_ACCOUNT_ID>/d1/database/${DATABASE_ID}/export`,
  )
}, 60000)

it('Given a repository path, When previewing, Then the script refuses it and writes nothing', async () => {
  const path = join(ROOT, `copy-${randomUUID()}.sql`)
  const result = await remote(['--dry-run', '--output', path])
  expect(result.code).toBe(2)
  expect(result.stderr).toContain('inside the repository')
  expect(existsSync(path)).toBe(false)
})

it.each([
  ['a missing output', ['--dry-run']],
  ['an unknown argument', ['--output', 'copy.sql', '--unknown']],
])(
  'Given %s, When invoked, Then usage is printed with exit code 2',
  async (_, args) => {
    const result = await remote(args)
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('Usage:')
  },
)

it.each([
  ['CLOUDFLARE_ACCOUNT_ID', {}],
  ['CLOUDFLARE_API_TOKEN', { CLOUDFLARE_ACCOUNT_ID: randomUUID() }],
])(
  'Given no %s, When exporting, Then its name is printed before any fetch',
  async (missing, environment) => {
    const result = await remote(['--output', output], environment)
    expect(result.code).toBe(2)
    expect(result.stderr.trim()).toBe(`${missing} is not set.`)
  },
)
