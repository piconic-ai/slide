import { expect, test } from 'vitest'
import { pageHashOf } from './page-key'
import { sha256Hex } from './sha256'

test('F50-AC288: Given 0–200 bytes including 63, 64 and 65, When hashed synchronously, Then every digest matches Web Crypto', async () => {
  for (let length = 0; length <= 200; length++) {
    const text = 'a'.repeat(length)
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(text),
    )
    expect(sha256Hex(text), String(length)).toBe(
      Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join(''),
    )
  }
})

test('F50-AC288: Given Japanese and emoji, When hashing the JSON sentences, Then the digest matches pageHashOf', async () => {
  const sentences = ['こんにちは', 'スライド 🐈‍⬛']
  expect(sha256Hex(JSON.stringify(sentences))).toBe(await pageHashOf(sentences))
})
