import { expect, test } from 'vitest'
import {
  expectedSeconds,
  FIRST_SHARD_HEAD_START,
  planShards,
  slowestFirst,
} from './shard-plan.mjs'

const names = (count, prefix = 'f') =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}.test.ts`)
const seconds = (paths, times) =>
  paths.reduce((sum, path) => sum + expectedSeconds(path, times), 0)

test('Given files of very different times, When they are split, Then each file is in one shard and the shards take about the same time', () => {
  const slow = names(24, 'slow')
  const times = Object.fromEntries(slow.map((path, i) => [path, 20 + i * 5]))
  const paths = [...names(200), ...slow]
  const shards = planShards(paths, times, 12)
  expect(shards).toHaveLength(12)
  expect(shards.flat().sort()).toEqual([...paths].sort())
  const loads = shards.map(
    (shard, i) =>
      seconds(shard, times) + (i === 0 ? FIRST_SHARD_HEAD_START : 0),
  )
  expect(Math.max(...loads) - Math.min(...loads)).toBeLessThan(10)
})

test('Given the same files in another order, When each shard works out the split by itself, Then all agree', () => {
  const paths = names(50)
  const times = { 'f3.test.ts': 40, 'f9.test.ts': 40 }
  expect(planShards([...paths].reverse(), times, 5)).toEqual(
    planShards(paths, times, 5),
  )
})

test('Given one shard, Then it has every file', () => {
  expect(planShards(['b', 'a'], {}, 1)).toEqual([['a', 'b']])
})

test('Given no file, Then every shard is empty', () => {
  expect(planShards([], {}, 3)).toEqual([[], [], []])
})

test('Given a listed file that is gone, Then it takes no room', () => {
  const paths = names(20)
  expect(planShards(paths, { 'gone.test.ts': 500 }, 4)).toEqual(
    planShards(paths, {}, 4),
  )
})

test('Given a file named as a property that every object has, Then it is taken as not listed', () => {
  expect(expectedSeconds('constructor', {})).toBe(expectedSeconds('new', {}))
})

test('Given listed and new files, Then the slowest come first and equals go by path', () => {
  expect(
    slowestFirst(['new2', 'mid', 'new1', 'slow'], { slow: 90, mid: 20 }),
  ).toEqual(['slow', 'mid', 'new1', 'new2'])
})
