import { expect, test } from 'vitest'
import {
  jsoncToJson,
  miniflareWorker,
  rateLimitOf,
  variableOf,
  variablesOf,
  unsupportedBinding,
  withoutProductionOnlyVars,
  type ResolvedWorker,
} from './worker-config'

test.each([
  [
    'a line comment after a value',
    '{"a": 1, // note\n "b": 2}',
    { a: 1, b: 2 },
  ],
  ['a block comment', '{"a": /* x */ 1}', { a: 1 }],
  [
    'a URL in a string',
    '{"a": "https://x.example/a//b"}',
    { a: 'https://x.example/a//b' },
  ],
  [
    'comment marks and a comma in a string',
    '{"a": "/* , ] */"}',
    { a: '/* , ] */' },
  ],
  [
    'an escaped quote in a string',
    '{"a": "say \\"//\\" ok"}',
    { a: 'say "//" ok' },
  ],
  [
    'trailing commas',
    '{"a": [1, 2,], "b": {"c": 1,},}',
    { a: [1, 2], b: { c: 1 } },
  ],
  ['a trailing comma before a comment', '{"a": [1,\n // last\n ]}', { a: [1] }],
  ['an unterminated block comment', '{"a": 1} /* never closed', { a: 1 }],
  ['a byte order mark', '\uFEFF{"a": 1}', { a: 1 }],
  ['Windows line ends', '{\r\n // c\r\n "a": 1,\r\n}', { a: 1 }],
])(
  'Given %s, When the JSONC is converted, Then the JSON has its value',
  (_name, text, value) => {
    expect(JSON.parse(jsoncToJson(text))).toEqual(value)
  },
)

test('Given a block comment between two tokens, When converted, Then they stay apart', () => {
  expect(jsoncToJson('[1/**/2]')).not.toContain('12')
})

const emptyOptions = {
  script: '',
  modules: true,
  name: 'test',
  compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'],
  d1Databases: undefined,
  r2Buckets: undefined,
  analyticsEngineDatasets: undefined,
  ratelimits: undefined,
  assets: undefined,
  browserRendering: undefined,
  ai: undefined,
  versionMetadata: undefined,
  bindings: undefined,
}
const worker = {
  name: 'test',
  compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'],
  env: {},
}
const simple = { limit: 5, period: 60 }

test.each([
  [{ type: 'd1', name: 'db', id: 'id' }, { d1Databases: { X: 'id' } }],
  [{ type: 'r2', name: 'files' }, { r2Buckets: { X: 'files' } }],
  [
    { type: 'analytics-engine-dataset', name: 'events' },
    { analyticsEngineDatasets: { X: { dataset: 'events' } } },
  ],
  [
    { type: 'rate-limit', namespace: '1', simple },
    { ratelimits: { X: { namespace_id: '1', simple } } },
  ],
  [{ type: 'assets' }, { assets: { directory: '/public', binding: 'X' } }],
  [{ type: 'browser' }, { browserRendering: { binding: 'X' } }],
  [{ type: 'ai', dev: { remote: true } }, { ai: { binding: 'X' } }],
  [{ type: 'version-metadata' }, { versionMetadata: 'X' }],
  [{ type: 'text', value: 'hi' }, { bindings: { X: 'hi' } }],
  [{ type: 'json', value: { a: 1 } }, { bindings: { X: { a: 1 } } }],
] as const)(
  'Given %j, When converted, Then the options include %j',
  (binding, expected) => {
    const resolved = { ...worker, env: { X: binding } }
    expect(unsupportedBinding(resolved)).toBeNull()
    expect(miniflareWorker(resolved, '/public')).toStrictEqual({
      ...emptyOptions,
      ...expected,
    })
  },
)

test('Given no bindings, When converted, Then all binding groups are undefined', () => {
  expect(miniflareWorker(worker, '.')).toStrictEqual(emptyOptions)
})

test('Given no compatibility date, When converted, Then the default date is used', () => {
  expect(miniflareWorker({ env: {} }, '.').compatibilityDate).toBe('2026-11-05')
})

test.each(['assets', 'browser', 'ai', 'version-metadata'])(
  'Given two %s bindings, When converted, Then the error names both',
  (type) => {
    expect(() =>
      miniflareWorker({ env: { FIRST: { type }, SECOND: { type } } }, '.'),
    ).toThrow(/"FIRST".*"SECOND"/)
  },
)

test.each([
  [{ type: 'kv' }, 'kv'],
  [null, 'unknown'],
  ['text', 'unknown'],
  [{ type: 1 }, 'unknown'],
] as const)(
  'Given %j, When checked, Then the first unsupported binding has type %s',
  (binding, type) => {
    expect(
      unsupportedBinding({
        env: { FIRST: binding, SECOND: { type: 'other' } },
      } as unknown as ResolvedWorker),
    ).toEqual({ name: 'FIRST', type })
  },
)

test('Given production translation variables, When filtered, Then only the other bindings remain', () => {
  const kept = { type: 'text', value: 'yes' }
  expect(
    withoutProductionOnlyVars({
      ...worker,
      env: {
        KEPT: kept,
        TRANSLATION_LIMITS: { type: 'json', value: {} },
        TRANSLATION_AI_GATEWAY: { type: 'text', value: 'gateway' },
      },
    }),
  ).toEqual({ ...worker, env: { KEPT: kept } })
})

test('Given no production-only variables, When filtered, Then the worker is returned unchanged', () => {
  expect(withoutProductionOnlyVars(worker)).toBe(worker)
})

test.each([
  ['a database with no id', { type: 'd1', name: 'x' }, 'id'],
  ['a bucket with no name', { type: 'r2' }, 'name'],
  ['a dataset with no name', { type: 'analytics-engine-dataset' }, 'name'],
  [
    'a rate limiter with no namespace',
    { type: 'rate-limit', simple: { limit: 1 } },
    'namespace',
  ],
  [
    'a rate limiter with no limits',
    { type: 'rate-limit', namespace: '1' },
    'simple',
  ],
  ['a variable with no value', { type: 'text' }, 'value'],
])(
  'Given %s, When its Miniflare options are made, Then it stops and names the binding and the missing field %#',
  (_label, binding, field) => {
    expect(() => miniflareWorker({ env: { B: binding } }, '/x')).toThrow(
      new RegExp(`The binding "B" of type "${binding.type}" has no ${field}`),
    )
  },
)

test('Given an empty string as a text variable, When its Miniflare options are made, Then it is kept (an empty value is a value)', () => {
  expect(
    miniflareWorker({ env: { EMPTY: { type: 'text', value: '' } } }, '/x')
      .bindings,
  ).toEqual({ EMPTY: '' })
})

test('Given a JSON variable that holds null, When its Miniflare options are made, Then null is kept (it is a value, not a missing one)', () => {
  expect(
    miniflareWorker({ env: { NOTHING: { type: 'json', value: null } } }, '/x')
      .bindings,
  ).toEqual({ NOTHING: null })
})

const readable = {
  env: {
    LIMIT: {
      type: 'rate-limit',
      namespace: '1',
      simple: { limit: 6, period: 60 },
    },
    NAME: { type: 'text', value: 'x' },
    LIMITS: { type: 'json', value: { a: 1 } },
    EMPTY: { type: 'text', value: '' },
    NOTHING: { type: 'json', value: null },
    DB: { type: 'd1', name: 'd', id: 'i' },
  },
}

test('Given a rate limiter, When its limit is read, Then it is the limit and period, and a name that is not a rate limiter has none', () => {
  expect(rateLimitOf(readable, 'LIMIT')).toEqual({ limit: 6, period: 60 })
  expect(rateLimitOf(readable, 'DB')).toBeUndefined()
  expect(rateLimitOf(readable, 'MISSING')).toBeUndefined()
})

test('Given variables, When one is read, Then it is the value, an empty value and null included, and a binding that is not a variable has none', () => {
  expect(variableOf(readable, 'NAME')).toBe('x')
  expect(variableOf(readable, 'LIMITS')).toEqual({ a: 1 })
  expect(variableOf(readable, 'EMPTY')).toBe('')
  expect(variableOf(readable, 'NOTHING')).toBeNull()
  expect(variableOf(readable, 'DB')).toBeUndefined()
  expect(variableOf(readable, 'MISSING')).toBeUndefined()
})

test('Given a Worker, When its variables are listed, Then they are the text and JSON bindings by name and nothing else', () => {
  expect(variablesOf(readable)).toEqual({
    NAME: 'x',
    LIMITS: { a: 1 },
    EMPTY: '',
    NOTHING: null,
  })
  expect(variablesOf({ env: {} })).toEqual({})
})
