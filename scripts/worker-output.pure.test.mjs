import { expect, test } from 'vitest'
import {
  WORKERS,
  workerOf,
  DEPLOY_ORDER,
  builtEnvProblems,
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
  expectedEnv: {},
  config: { name: 'slide', env: {} },
  assetCount: 1,
}

test('CFC-AC4: Given a matching name and one asset, When checked, Then the output passes', () => {
  expect(checkWorkerOutput(valid)).toEqual([])
})

test.each([
  [{ name: 'other', env: {} }, '"other"'],
  [{ env: {} }, 'undefined'],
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

test('REL-AC14: Given both Worker modes, When selecting deploy targets, Then assets precede production and each resolves to its Worker', () => {
  expect(DEPLOY_ORDER).toEqual(['service-assets', 'production'])
  expect(DEPLOY_ORDER.map(workerOf)).toEqual([WORKERS[1], WORKERS[0]])
  expect(workerOf('other')).toBeUndefined()
})

test('CFC-AC6: Given equal nested bindings, When comparing the built env, Then there are no problems', () => {
  const env = { LIMITS: { type: 'json', value: { uploads: [1, 2] } } }
  expect(builtEnvProblems(env, structuredClone(env))).toEqual([])
})

test('CFC-AC6: Given missing, differing and extra bindings, When checking the output, Then problems contain sorted names and omit values', () => {
  const secret = 'secret-token-123'
  const expectedEnv = {
    MISSING: {},
    JSON: { type: 'json', value: { limit: 1 } },
    TEXT: { type: 'text', value: secret },
  }
  const env = {
    TEXT: { type: 'text', value: '' },
    JSON: { type: 'json', value: { limit: 2 } },
    EXTRA: secret,
  }
  const problems = checkWorkerOutput({
    ...valid,
    expectedEnv,
    config: { ...valid.config, env },
  })
  expect(problems).toEqual([
    'built env has EXTRA, which cloudflare.config.ts does not',
    'built env JSON differs from cloudflare.config.ts',
    'built env lacks MISSING',
    'built env TEXT differs from cloudflare.config.ts',
  ])
  expect(problems.join(' ')).not.toContain(secret)
})

test.each([
  [null, {}],
  [{}, undefined],
  [[], 'env'],
])(
  'CFC-AC6: Given envs %j and %j, When either has the wrong shape, Then the missing env is reported once',
  (expected, built) => {
    expect(builtEnvProblems(expected, built)).toEqual(['built env is missing'])
  },
)
