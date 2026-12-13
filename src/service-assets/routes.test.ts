import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import worker from './routes'

const platform = await getPlatformProxy<{ ARCHIVE: R2Bucket }>({
  configPath: 'wrangler.assets.jsonc',
  persist: false,
})
afterAll(() => platform.dispose())
const path = '/components/assets/'
const get = (name: string, init?: RequestInit) =>
  worker.fetch(
    new Request('https://slide.community' + path + name, init),
    platform.env,
  )

test('Given an archived stylesheet, when an older page requests it, then its bytes, media type and revalidation still work', async () => {
  const name = 'app.0123456789abcdef0123.css'
  await platform.env.ARCHIVE.put(name, '.archived { color: green }')
  const response = await get(name)
  expect(await response.text()).toContain('.archived')
  expect(response.headers.get('Content-Type')).toContain('text/css')
  expect(response.headers.get('Cache-Control')).toContain('immutable')
  expect(await (await get(name, { method: 'HEAD' })).text()).toBe('')
  expect(
    (
      await get(name, {
        headers: { 'If-None-Match': response.headers.get('ETag')! },
      })
    ).status,
  ).toBe(304)
})

test('Given a missing or mutable path, when an asset misses, then the archive exposes only immutable service files', async () => {
  await platform.env.ARCHIVE.put('router.js', 'not an archived entry')
  for (const key of [
    'router.js',
    'unknown.js',
    'app.12345678901234567890.css',
    'ignored.html',
  ])
    expect((await get(key)).status).toBe(404)
  expect(
    (await get('app.0123456789abcdef0123.css', { method: 'POST' })).status,
  ).toBe(404)
})
