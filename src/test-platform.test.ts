import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  const { env, dispose } = await getPlatformProxy({
    worker: {
      env: {
        KEPT: { type: 'text', value: 'yes' },
        TRANSLATION_LIMITS: { type: 'json', value: { a: 1 } },
        TRANSLATION_AI_GATEWAY: { type: 'text', value: 'g' },
      },
    },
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

test('Given an unsupported binding, When opened, Then the error names the binding and type', async () => {
  await expect(
    getPlatformProxy({
      persist: false,
      worker: { env: { CACHE: { type: 'kv' } } },
    }),
  ).rejects.toThrow(
    'the given worker: the binding "CACHE" of type "kv" is not built for tests',
  )
})

test('Given a worker of its own, When opened, Then only its bindings are there', async () => {
  const proxy = await getPlatformProxy({
    persist: false,
    worker: { env: { ONLY: { type: 'r2', name: 'b' } } },
  })
  expect(Object.keys(proxy.env)).toEqual(['ONLY'])
  await proxy.dispose()
})

test('Given service-assets mode, When opened, Then only ARCHIVE is there', async () => {
  const proxy = await getPlatformProxy({
    persist: false,
    mode: 'service-assets',
  })
  expect(Object.keys(proxy.env)).toEqual(['ARCHIVE'])
  await proxy.dispose()
})

const assetsWorker = { env: { A: { type: 'assets' } } }

test('Given an assets directory, When opened, Then the binding serves its files', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'test-assets-'))
  dirs.push(folder)
  await writeFile(join(folder, 'hello.txt'), 'hi')
  const proxy = await getPlatformProxy<{ A: Fetcher }>({
    persist: false,
    worker: assetsWorker,
    assetsDirectory: folder,
  })
  expect(
    await (await proxy.env.A.fetch('https://x.example/hello.txt')).text(),
  ).toBe('hi')
  await proxy.dispose()
})

test('Given a missing assets directory, When opened, Then the error names the directory', async () => {
  await expect(
    getPlatformProxy({
      persist: false,
      worker: assetsWorker,
      assetsDirectory: './nope',
    }),
  ).rejects.toThrow(/the given worker: the assets directory .*nope is missing/)
})
