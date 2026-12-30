import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

const SLOW = 28 // curl's own code for a time limit that was reached
const FIRST = 'http://first.example/ubuntu/'
const LIST = `${FIRST}\tpriority:1\nhttps://second.example/ubuntu/\tpriority:2\n`

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mirrors-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Runs the script with a curl that ends as told, and gives what it did. */
function choose(list, curlExit) {
  const command = (name, body) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  command('curl', `echo "$@" > "${dir}/asked"; exit ${curlExit}`)
  command('sudo', 'exec "$@"')
  const path = join(dir, 'list.txt')
  if (list !== null) writeFileSync(path, list)
  const said = execFileSync('scripts/prefer-fast-mirror.sh', [path], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      CODENAME: 'resolute',
    },
  })
  return { said, list: list === null ? null : readFileSync(path, 'utf8') }
}

test('Given a first mirror that answers in time, When it is tried, Then the list stays as it is', () => {
  expect(choose(LIST, 0).list).toBe(LIST)
  const asked = readFileSync(join(dir, 'asked'), 'utf8')
  expect(asked).toContain(
    `${FIRST}dists/resolute/main/binary-amd64/Packages.gz`,
  )
  expect(asked).toContain('--max-time 3')
})

test('Given a first mirror that is slow, When it is tried, Then it goes last and the others keep their places', () => {
  const { said, list } = choose(LIST, SLOW)
  expect(list).toBe(LIST.replace('priority:1', 'priority:9'))
  expect(said).toContain(`${FIRST} is slow`)
})

test('Given a space after the place of a slow mirror, When it is tried, Then it still goes last', () => {
  const { list } = choose(LIST.replace('priority:1', 'priority:1 '), SLOW)
  expect(list).toBe(LIST.replace('priority:1', 'priority:9'))
})

test.each([
  ['no list', null],
  ['an empty list', ''],
  ['a list without places', `${FIRST}\n`],
])(
  'Given %s, When the script runs, Then it changes nothing and does not fail',
  (_name, list) => {
    expect(choose(list, SLOW).list).toBe(list)
  },
)
