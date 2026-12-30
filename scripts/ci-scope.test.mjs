import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { ciScope } from './ci-scope.mjs'

const workflow = readFileSync(
  new URL('../.github/workflows/ci.yml', import.meta.url),
  'utf8',
)

const run = (input) =>
  spawnSync('node', ['scripts/ci-scope-run.mjs'], { input, encoding: 'utf8' })

test('Given the tests that CI runs on Firefox and WebKit, Then each exists and a change to it runs them', () => {
  const files = workflow.match(/\S+\.browser\.test\.ts/g) ?? []
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    expect(existsSync(new URL(`../${file}`, import.meta.url)), file).toBe(true)
    expect(ciScope([file]).viewer, file).toBe(true)
  }
})

test('Given the shards of the non-pure tests, Then the matrix, the split and the merged reports agree on their number', () => {
  const shards = workflow.match(/shard: \[pure, ([\d, ]+)\]/)[1].split(', ')
  const count = shards.length
  expect(shards).toEqual(Array.from({ length: count }, (_, i) => `${i + 1}`))
  expect(workflow).toContain(`--shard=\${{ matrix.shard }}/${count} `)
  expect(workflow).toContain(`(non-pure shard {0}/${count})`)
  expect(workflow).toContain(`for shard in pure {1..${count}}; do`)
})

test('Given changed paths on stdin, When the command runs, Then it prints the job outputs', () => {
  const result = run('README.md\nsrc/articles/store.ts\n')
  expect(result.stdout).toBe('code=true\nviewer=false\n')
  expect(result.status).toBe(0)
})

test('Given no changed path, When the command runs, Then it fails so that CI stops', () => {
  const result = run('\n')
  expect(result.stdout).toBe('')
  expect(result.status).not.toBe(0)
})
