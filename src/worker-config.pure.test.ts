import { expect, test } from 'vitest'
import { jsoncToJson, miniflareWorker, unsupportedKey } from './worker-config'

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

test.each([
  ['a binding that is built', { d1_databases: [{ binding: 'DB' }] }, null],
  ['keys only a deploy reads', { routes: [{}], triggers: { crons: [] } }, null],
  [
    'a kind of binding that is not built',
    { kv_namespaces: [{ id: '1' }] },
    'kv_namespaces',
  ],
  [
    'a kind this list does not know',
    { worker_loaders: [{ binding: 'L' }] },
    'worker_loaders',
  ],
  ['an empty list of an unbuilt kind', { kv_namespaces: [] }, null],
  [
    'an empty nest of an unbuilt kind',
    { durable_objects: { bindings: [] } },
    null,
  ],
  [
    'a nest with a binding in it',
    { durable_objects: { bindings: [{ name: 'D' }] } },
    'durable_objects',
  ],
])(
  'Given %s, When the keys are checked, Then the answer is %j',
  (_name, config, key) => {
    expect(unsupportedKey(config)).toBe(key)
  },
)

test('Given a configuration, When its bindings become Miniflare options, Then each kind is named by its binding', () => {
  const options = miniflareWorker(
    {
      name: 'w',
      compatibility_flags: ['nodejs_compat'],
      d1_databases: [{ binding: 'DB', database_id: 'id-1' }],
      r2_buckets: [{ binding: 'FILES', bucket_name: 'files' }],
      analytics_engine_datasets: [{ binding: 'A', dataset: 'events' }],
      ratelimits: [
        { name: 'L', namespace_id: '7', simple: { limit: 5, period: 60 } },
      ],
      assets: { directory: './public', binding: 'ASSETS' },
      browser: { binding: 'BROWSER' },
      ai: { binding: 'AI' },
      version_metadata: { binding: 'VERSION' },
      vars: { ORIGIN: 'https://x.example', LIMITS: { a: 1 } },
    },
    '/abs/public',
  )
  expect(options).toMatchObject({
    name: 'w',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: 'id-1' },
    r2Buckets: { FILES: 'files' },
    analyticsEngineDatasets: { A: { dataset: 'events' } },
    ratelimits: { L: { namespace_id: '7', simple: { limit: 5, period: 60 } } },
    assets: { directory: '/abs/public', binding: 'ASSETS' },
    browserRendering: { binding: 'BROWSER' },
    ai: { binding: 'AI' },
    versionMetadata: 'VERSION',
    bindings: { ORIGIN: 'https://x.example', LIMITS: { a: 1 } },
  })
})

test('Given assets without a binding, When the options are made, Then no assets are opened', () => {
  const options = miniflareWorker(
    { assets: { directory: './dist/service-assets' } },
    '/abs/dist',
  )
  expect(options.assets).toBeUndefined()
  expect(options.d1Databases).toBeUndefined()
})
