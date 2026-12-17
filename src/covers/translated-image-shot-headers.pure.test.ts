import { expect, test } from 'vitest'
import {
  translatedImageHeaders,
  translatedImageShotKey,
  translatedImageShotResponse,
} from './translated-image-shot'

test('F50-AC239: Given a weak ETag, When building image headers, Then only the same-origin JPEG revalidation headers are returned', () => {
  expect(translatedImageHeaders('W/"x"')).toStrictEqual({
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-cache',
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
    ETag: 'W/"x"',
  })
})

test('F50-AC239: Given an English cover, When served, Then the 200 response uses the image headers for its ETag', async () => {
  const key = await translatedImageShotKey({
    kind: 'cover',
    deploymentId: '12345678-1234-4321-8321-123456789abc',
  })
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
