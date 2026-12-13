import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy, readWorkerConfig } from './test-platform'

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

test('Given a configuration that turns translation on, When the bindings are opened, Then translation is unset and the other variables stay', async () => {
  const path = await configFile(
    '{ "name": "x", "vars": { "KEPT": "yes", "TRANSLATION_LIMITS": { "a": 1 }, "TRANSLATION_AI_GATEWAY": "g" } }',
  )
  const { env, dispose } = await getPlatformProxy<Record<string, unknown>>({
    configPath: path,
    persist: false,
  })
  expect(env.KEPT).toBe('yes')
  expect(env).not.toHaveProperty('TRANSLATION_LIMITS')
  expect(env).not.toHaveProperty('TRANSLATION_AI_GATEWAY')
  await dispose()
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

test('Given a configuration with a binding this helper does not build, When the bindings are opened, Then it stops and names the key', async () => {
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

test("Given a configuration with assets in its own folder, When the bindings are opened from another folder, Then the assets are read from the configuration's folder", async () => {
  const path = await configFile(
    '{ "name": "x", "assets": { "directory": "./pub", "binding": "A" } }',
  )
  const folder = dirname(path)
  await mkdir(join(folder, 'pub'))
  await writeFile(join(folder, 'pub', 'hello.txt'), 'hi')
  const proxy = await getPlatformProxy<{ A: Fetcher }>({
    configPath: path,
    persist: false,
  })
  const response = await proxy.env.A.fetch('https://x.example/hello.txt')
  expect(await response.text()).toBe('hi')
  await proxy.dispose()
})

test('Given assets whose folder is missing, When the bindings are opened, Then it stops and names the folder', async () => {
  const path = await configFile(
    '{ "name": "x", "assets": { "directory": "./nope", "binding": "A" } }',
  )
  await expect(
    getPlatformProxy({ configPath: path, persist: false }),
  ).rejects.toThrow(/assets directory .*nope is missing/)
})

test('Given a configuration with empty lists of unbuilt kinds, When the bindings are opened, Then it opens', async () => {
  const path = await configFile(
    '{ "name": "x", "kv_namespaces": [], "durable_objects": { "bindings": [] } }',
  )
  const proxy = await getPlatformProxy({ configPath: path, persist: false })
  await proxy.dispose()
})
