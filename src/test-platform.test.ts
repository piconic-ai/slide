import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import {
  getPlatformProxy,
  jsoncToJson,
  readWorkerConfig,
} from './test-platform'

const dirs: string[] = []
afterAll(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true }))))

/** A configuration file in a directory of its own; returns its path. */
async function configFile(text: string) {
  const dir = await mkdtemp(join(tmpdir(), 'test-platform-'))
  dirs.push(dir)
  const path = join(dir, 'worker.jsonc')
  await writeFile(path, text)
  return path
}

test('Given the Worker configuration, When the bindings are opened, Then a database, buckets and variables are there and keep nothing after dispose', async () => {
  const first = await getPlatformProxy<{
    DB: D1Database
    UPLOADS: R2Bucket
    CONTENT_ORIGIN: string
  }>({ persist: false })
  expect(first.env.CONTENT_ORIGIN).toMatch(/^https:\/\//)
  expect(
    await first.env.DB.prepare('SELECT 1 AS one').first<number>('one'),
  ).toBe(1)
  await first.env.UPLOADS.put('kept', 'bytes')
  expect(await (await first.env.UPLOADS.get('kept'))?.text()).toBe('bytes')
  await first.dispose()

  const second = await getPlatformProxy<{ UPLOADS: R2Bucket }>({
    persist: false,
  })
  expect(await second.env.UPLOADS.get('kept')).toBeNull()
  await second.dispose()
})

test('Given a configuration with comments and trailing commas, When it is read, Then the values come out', async () => {
  const path = await configFile(`{
    // the name
    "name": "x", // trailing
    "routes": [
      { "pattern": "https://a.example/*" },
    ],
  }`)
  const config = readWorkerConfig(path)
  expect(config.name).toBe('x')
  expect(config.routes).toEqual([{ pattern: 'https://a.example/*' }])
})

test('Given a configuration with a binding this helper does not build, When the bindings are opened, Then it stops and names the binding', async () => {
  const path = await configFile(
    '{ "name": "x", "kv_namespaces": [{ "binding": "KV", "id": "1" }] }',
  )
  await expect(
    getPlatformProxy({ configPath: path, persist: false }),
  ).rejects.toThrow(/"kv_namespaces" is not built for tests/)
})

test('Given a configuration of its own, When the bindings are opened, Then only its bindings are there', async () => {
  const path = await configFile(
    '{ "name": "x", "r2_buckets": [{ "binding": "ONLY", "bucket_name": "b" }] }',
  )
  const proxy = await getPlatformProxy<Record<string, unknown>>({
    configPath: path,
    persist: false,
  })
  expect(Object.keys(proxy.env)).toEqual(['ONLY'])
  await proxy.dispose()
})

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
])(
  'Given %s, When the JSONC is converted, Then the JSON has its value',
  (_name, text, value) => {
    expect(JSON.parse(jsoncToJson(text))).toEqual(value)
  },
)
