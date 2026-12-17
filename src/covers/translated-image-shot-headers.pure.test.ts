import { expect, test } from 'vitest'
import {
  translatedImageHeaders,
  translatedImageShotKey,
  translatedImageShotResponse,
} from './translated-image-shot'

test('Given a weak ETag, When building image headers, Then only the same-origin JPEG revalidation headers are returned', () => {
  expect(translatedImageHeaders('W/"x"')).toStrictEqual({
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-cache',
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
    ETag: 'W/"x"',
  })
})

test('Given an English cover, When served, Then the 200 response uses the image headers for its ETag', async () => {
  const deploymentId = '12345678-1234-4321-8321-123456789abc'
  const target = { kind: 'cover', deploymentId } as const
  const key = await translatedImageShotKey(target, 'en')
  const result = { kind: 'shot', bytes: new Uint8Array([255, 216]) } as const
  const { reader } = translatedImageShotResponse(
    { eligibility: 'eligible', key, result },
    0,
  )
  expect(reader).toStrictEqual({
    status: 200,
    headers: translatedImageHeaders(key.etag),
  })
})
