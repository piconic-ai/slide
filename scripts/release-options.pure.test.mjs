import { expect, test } from 'vitest'
import {
  DEPLOY_ARGS,
  childEnvironment,
  missingSetting,
  parseArgs,
  redacted,
  refusal,
  releaseSettings,
} from './release-options.mjs'

const none = new Set()

test.each([
  [{}, 'no WORKERS_CI'],
  [{ WORKERS_CI: '0', WORKERS_CI_BRANCH: 'release' }, 'WORKERS_CI is 0'],
  [{ WORKERS_CI: '1' }, 'no branch'],
  [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }, 'the main branch'],
  [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'releases' }, 'a look-alike branch'],
  [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feat/x' }, 'a preview branch'],
  [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: '' }, 'an empty branch'],
])(
  'REL-AC10: Given %j (%s), When the run is judged, Then it is refused before anything runs',
  (env) => {
    expect(refusal(env, none)).toEqual(expect.any(String))
  },
)

test('REL-AC10: Given Workers Builds building the release branch, When the run is judged, Then it may go on', () => {
  expect(
    refusal({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'release' }, none),
  ).toBeNull()
})

test('REL-AC10: Given the explicit flag in a Workers Builds build of another branch, When the run is judged, Then it is still refused', () => {
  for (const branch of ['main', 'feat/x', undefined])
    expect(
      refusal(
        { WORKERS_CI: '1', WORKERS_CI_BRANCH: branch },
        new Set(['allow-outside-ci']),
      ),
    ).toEqual(expect.any(String))
})

test('REL-AC10: Given the explicit flag, When the run is judged outside Workers Builds, Then it may go on', () => {
  expect(refusal({}, new Set(['allow-outside-ci']))).toBeNull()
})

test('REL-AC10: Given the arguments, When they are read, Then options and the one flag are kept and anything else is refused', () => {
  const parsed = parseArgs([
    '--vite',
    '/bin/vite',
    '--database',
    'slide',
    '--allow-outside-ci',
    '--site',
    'https://a.example',
  ])
  expect(parsed?.options).toEqual({
    vite: '/bin/vite',
    database: 'slide',
    site: 'https://a.example',
  })
  expect(parsed?.flags.has('allow-outside-ci')).toBe(true)
  expect(parseArgs(['stray'])).toBeNull()
  expect(parseArgs(['--site'])).toBeNull()
  expect(parseArgs(['--'])).toBeNull()
  expect(parseArgs([])).toEqual({ options: {}, flags: new Set() })
})

test('REL-AC7: Given secrets, When a log text is redacted, Then every copy of each is replaced and empty or missing secrets change nothing', () => {
  const text = 'a SECRET-1 b SECRET-1 c TOKEN-2 d'
  expect(redacted(text, ['SECRET-1', 'TOKEN-2'])).toBe(
    'a [redacted] b [redacted] c [redacted] d',
  )
  expect(redacted(text, [undefined, '', null])).toBe(text)
})

const databaseId = '00000000-0000-4000-8000-000000000001'

test('REL-AC10: Given a parsed Worker configuration, When reading release settings, Then only string text bindings, the account and the DB id are selected', () => {
  const env = {
    PUBLIC_ORIGIN: { type: 'text', value: 'https://slide.community' },
    EMPTY: { type: 'text', value: '' },
    INVALID: { type: 'text', value: 1 },
    UPLOAD_LIMITS: { type: 'json', value: {} },
    AUTH_RATE_LIMITER: { type: 'rate-limit' },
    DB: { type: 'd1', id: databaseId },
  }
  expect(releaseSettings({ accountId: 'account', worker: { env } })).toEqual({
    vars: { PUBLIC_ORIGIN: 'https://slide.community', EMPTY: '' },
    accountId: 'account',
    databaseId,
  })
})

test.each([
  {},
  null,
  'config',
  { accountId: 1 },
  { worker: { env: { DB: { type: 'kv', id: databaseId } } } },
  { worker: { env: { DB: { type: 'd1', id: 7 } } } },
])(
  'REL-AC10: Given incomplete configuration %j, When reading settings, Then missing settings are empty or undefined',
  (config) => {
    expect(releaseSettings(config)).toStrictEqual({
      vars: {},
      accountId: undefined,
      databaseId: undefined,
    })
  },
)

const origins = { site: 'a', content: 'b', admin: 'c' }
const missingOrigin = 'an origin to check is missing or is not an origin'
const missingAccount = 'cloudflare.config.ts has no account id for cf'
const missingDatabase =
  'cloudflare.config.ts has no D1 database id for the DB binding'

test.each([
  [origins, 'acct', databaseId, null],
  [{ ...origins, site: null }, undefined, undefined, missingOrigin],
  [{ ...origins, admin: null }, 'acct', undefined, missingOrigin],
  [origins, undefined, undefined, missingAccount],
  [origins, '', undefined, missingAccount],
  [origins, 'acct', undefined, missingDatabase],
  [origins, 'acct', '', missingDatabase],
  [origins, 'acct', 123, missingDatabase],
])(
  'REL-AC10: Given origins %j, account %j and database %j, When checking the settings, Then the result is %j',
  (input, account, database, expected) => {
    expect(missingSetting(input, account, database)).toBe(expected)
  },
)

test('REL-AC7: Given a Workers Builds environment, When preparing child environments, Then only the main Worker inherits its overrides and neither child inherits the webhook', () => {
  const overrides = {
    WRANGLER_CI_OVERRIDE_NAME: 'slide',
    WRANGLER_CI_MATCH_TAG: 'tag',
    CLOUDFLARE_CI_OVERRIDE_WORKER_NAME: 'slide',
    CLOUDFLARE_CI_MATCH_WORKER_TAG: 'tag',
  }
  const env = Object.freeze({
    ...overrides,
    DISCORD_WEBHOOK_URL: 'secret',
    PATH: '/bin',
  })
  expect(childEnvironment(env, { assets: false })).toEqual({
    ...overrides,
    PATH: '/bin',
  })
  expect(childEnvironment(env, { assets: true })).toEqual({ PATH: '/bin' })
})

test('REL-AC14: Given either Worker, When deploying it, Then cf forces a prebuilt deploy without provisioning', () => {
  expect(DEPLOY_ARGS).toEqual([
    'deploy',
    '--prebuilt',
    '--no-provision',
    '--force',
  ])
})
