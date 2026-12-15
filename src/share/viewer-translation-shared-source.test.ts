import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => vi.unstubAllGlobals())

test('F50-AC61 F50-AC62 F50-AC76: Given a shared source, When two frames request the same sentences during and after prefetch, Then one POST serves all three requests', async () => {
  const endpoint = '/api/translation'
  const translated = ['Hello']
  const fetch = vi.fn(async () => ({
    ok: true,
    json: async () => ({ translated: true, texts: translated }),
  }))
  vi.stubGlobal('fetch', fetch)
  const source = createTranslationSource(endpoint, 'en')

  const ahead = source.get(['こんにちは'], true)
  const current = source.get(['こんにちは'])
  expect(await Promise.all([ahead, current])).toEqual([translated, translated])
  expect(await source.get(['こんにちは'])).toEqual(translated)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({ method: 'POST' }),
  )
})
