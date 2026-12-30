import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

const TIMED_OUT = 124 // what `timeout` ends with
const LIST =
  'http://first.example/ubuntu/\tpriority:1\nhttps://second.example/ubuntu/\tpriority:2\n'
const LAST = LIST.replace('priority:1', 'priority:9')
// As Playwright 1.64.1 tells it.
const MISSING =
  'Missing system dependencies (2):\n  fonts-unifont\n  libpango-1.0-0'

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mirrors-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const read = (name) =>
  existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null

/** Runs the script where fetching ends as told, and gives what it did. */
function choose({ list = LIST, missing = MISSING, ends = 0 }) {
  const command = (name, body) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  writeFileSync(join(dir, 'missing.txt'), missing)
  command(
    'pnpm',
    `echo "$@" > "${dir}/asked"; cat "${dir}/missing.txt"; exit 1`,
  )
  command('sudo', 'exec "$@"')
  command('timeout', `echo "$@" > "${dir}/fetched"; exit ${ends}`)
  if (list !== null) writeFileSync(join(dir, 'list'), list)
  execFileSync('scripts/prefer-fast-mirror.sh', ['webkit', join(dir, 'list')], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    stdio: 'pipe',
  })
  return { list: read('list'), fetched: read('fetched'), asked: read('asked') }
}

test('Given packages that come in time, When they are fetched, Then the mirrors keep their places and nothing is installed', () => {
  const { list, fetched, asked } = choose({})
  expect(list).toBe(LIST)
  expect(asked).toContain('install-deps --dry-run webkit')
  expect(fetched).toContain('--download-only')
  expect(fetched).toMatch(/ fonts-unifont libpango-1\.0-0\n$/)
})

test.each([
  ['are cut off by the limit', TIMED_OUT],
  ['cannot be fetched', 100],
])(
  'Given packages that %s, When they are fetched, Then the first mirror goes last and the others keep their places',
  (_name, ends) => {
    expect(choose({ ends }).list).toBe(LAST)
  },
)

test('Given a space after the place of the first mirror, When it is slow, Then it still goes last', () => {
  const list = LIST.replace('priority:1', 'priority:1 ')
  expect(choose({ list, ends: TIMED_OUT }).list).toBe(LAST)
})

test.each([
  ['no list', { list: null }],
  ['an empty list', { list: '' }],
  ['a list without places', { list: 'http://first.example/ubuntu/\n' }],
  ['no package that is missing', { missing: '' }],
])(
  'Given %s, When the script runs, Then it fetches nothing, changes nothing and does not fail',
  (_name, given) => {
    const did = choose({ ...given, ends: TIMED_OUT })
    expect(did.fetched).toBeNull()
    expect(did.list).toBe(given.list === undefined ? LIST : given.list)
  },
)
