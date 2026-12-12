import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { storedFileUrl } from './stored-file'
import { serveStoredFile } from './stored-file-store'

const platform = await getPlatformProxy<Env>({ persist: false })
afterAll(() => platform.dispose())

const ref = {
  deploymentId: '9a093341-8da7-45ac-89be-db566fecb5a4',
  sha256: 'a'.repeat(64),
  objectKey: '9a093341-8da7-45ac-89be-db566fecb5a4/0/lease',
}

test('Given a stored object, When served, Then its bytes are cacheable and tagged by deployment', async () => {
  await platform.env.UPLOADS.put(ref.objectKey, 'bytes')
  const response = await serveStoredFile(
    platform.env.UPLOADS,
    new Request(storedFileUrl(ref)),
  )
  expect(await response.text()).toBe('bytes')
  expect(response.headers.get('Cache-Control')).toBe(
    'public, max-age=31536000, immutable',
  )
  expect(response.headers.get('Cache-Tag')).toBe(
    `deployment-${ref.deploymentId}`,
  )
})

test.each([
  [
    'a missing object',
    new Request(storedFileUrl({ ...ref, objectKey: 'none' })),
  ],
  ['a POST', new Request(storedFileUrl(ref), { method: 'POST' })],
  ['an unknown URL', new Request('https://content-files.internal/other')],
])(
  'Given %s, When served, Then it is 404 and not cached',
  async (_, request) => {
    const response = await serveStoredFile(platform.env.UPLOADS, request)
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  },
)
