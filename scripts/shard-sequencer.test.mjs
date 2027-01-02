import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import ShardSequencer from './shard-sequencer.mjs'

const times = JSON.parse(
  readFileSync(new URL('./shard-times.json', import.meta.url), 'utf8'),
)
const root = '/checkout'
const [slow] = Object.entries(times).sort(([, a], [, b]) => b - a)[0]

// What Vitest gives a sequencer, as far as it is read here.
const context = (shard) => ({
  config: { root, shard, sequence: {} },
  cache: {
    getFileTestResults: () => undefined,
    // Vitest starts with the largest file; the last new one is made that.
    getFileStats: (key) => ({ size: key.includes('new29.') ? 2 : 1 }),
  },
})
const project = {
  name: '',
  config: { root, isolate: true, sequence: { groupOrder: 0 } },
}
const file = (path) => ({ moduleId: `${root}/${path}`, project })
const files = [
  ...Array.from({ length: 30 }, (_, i) => file(`src/new${i}.test.ts`)),
  file(slow),
]

test('Given the files of a run, When each shard takes its own, Then every file runs once', async () => {
  const taken = await Promise.all(
    [1, 2, 3].map((index) =>
      new ShardSequencer(context({ index, count: 3 })).shard(files),
    ),
  )
  expect(taken.flat()).toHaveLength(files.length)
  expect(new Set(taken.flat())).toEqual(new Set(files))
})

test('Given a shard, When its files are put in order, Then the slowest starts first', async () => {
  const sorted = await new ShardSequencer(context({ index: 1, count: 3 })).sort(
    files,
  )
  expect(sorted).toHaveLength(files.length)
  expect(sorted[0]).toBe(files.at(-1))
})

test('Given a run that is not split, When its files are put in order, Then the order is the one of Vitest', async () => {
  const sorted = await new ShardSequencer(context(undefined)).sort(files)
  expect(sorted[0]).toBe(files[29])
  expect(sorted).toHaveLength(files.length)
})
