import { expect, test } from 'vitest'
import {
  WORKERS,
  viteBuildArgs,
  DRY_RUN_ARGS,
  checkWorkerOutput,
} from './worker-output.mjs'

test('CFC-AC4: Given both Workers, When preparing builds, Then production runs first with the default mode', () => {
  expect(WORKERS).toEqual([
    { mode: 'production', name: 'slide' },
    { mode: 'service-assets', name: 'slide-service-assets' },
  ])
  const args = ['exec', 'vite', 'build', '-c', 'vite.worker.config.ts']
  expect(viteBuildArgs('production')).toEqual(args)
  expect(viteBuildArgs('service-assets')).toEqual([
    ...args,
    '--mode',
    'service-assets',
  ])
})

test('CFC-AC4: Given a Build Output, When preparing deployment validation, Then cf runs a prebuilt dry run', () => {
  expect(DRY_RUN_ARGS).toEqual([
    'exec',
    'cf',
    'deploy',
    '--prebuilt',
    '--dry-run',
  ])
})

const valid = {
  expectedName: 'slide',
  config: { name: 'slide' },
  assetCount: 1,
}

test('CFC-AC4: Given a matching name and one asset, When checked, Then the output passes', () => {
  expect(checkWorkerOutput(valid)).toEqual([])
})

test.each([
  [{ name: 'other' }, '"other"'],
  [{}, 'undefined'],
])(
  'CFC-AC4: Given config %j, When checked, Then the problem includes the expected and actual names',
  (config, actual) => {
    expect(checkWorkerOutput({ ...valid, config })).toEqual([
      `Expected Worker name slide, got ${actual}`,
    ])
  },
)

test.each([null, [], new Date(0)].map((config) => ({ config })))(
  'CFC-AC4: Given config $config, When checked, Then the config shape is reported',
  ({ config }) => {
    expect(checkWorkerOutput({ ...valid, config })).toEqual([
      'Worker config must be a plain object',
    ])
  },
)

test.each([0, 1.5, -1])(
  'CFC-AC4: Given an asset count of %s, When checked, Then the problem includes the invalid count',
  (assetCount) => {
    expect(checkWorkerOutput({ ...valid, assetCount })).toEqual([
      `Expected a positive integer asset count, got ${assetCount}`,
    ])
  },
)
