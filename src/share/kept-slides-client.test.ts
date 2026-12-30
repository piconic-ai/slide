import { afterEach, expect, test, vi } from 'vitest'
import { pageHashOf } from '../translations/page-key'
import { keptPagesOf } from './kept-slides'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => vi.unstubAllGlobals())

const texts = ['  は\u3099ら \n  の花 ']
const normalized = ['ばら の花']
const translated = ['Rose']

function stubService() {
  const fetch = vi.fn(async () => ({
    ok: true,
    json: async () => ({ translated: true, texts: translated }),
  }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

test.each([translated, null].map((answer) => ({ answer })))(
  'F50-AC288: Given a kept answer $answer, When any lookup runs first, Then it returns the answer without fetching',
  async ({ answer }) => {
    const fetch = stubService()
    const kept = keptPagesOf(
      new Map([
        [
          await pageHashOf(normalized),
          answer
            ? { kind: 'translated', texts: answer }
            : { kind: 'untranslatable' },
        ],
      ]),
    )
    const source = () =>
      createTranslationSource('/api/translation', 'en', undefined, kept)
    expect(source().answered(texts)).toEqual(answer)
    expect(await source().get(texts)).toEqual(answer)
    expect(await source().page(1, texts, 'current', { normalized })).toEqual(
      answer,
    )
    expect(await source().joinPending(1, texts)).toEqual(answer)
    const stream = createTranslationSource(
      '/api/translation',
      'en',
      {
        signal: new AbortController().signal,
        caps: { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 1000 },
      },
      kept,
    )
    expect(await stream.page(1, texts, 'current', { normalized })).toEqual(
      answer,
    )
    expect(stream.answered(texts)).toEqual(answer)
    expect(fetch).not.toHaveBeenCalled()
  },
)

test.each(['missing', 'wrong count'])(
  'F50-AC288: Given a kept page with %s, When requested twice, Then one POST serves both requests',
  async (reason) => {
    const fetch = stubService()
    const key = await pageHashOf(reason === 'missing' ? ['別の文'] : normalized)
    const source = createTranslationSource(
      '/api/translation',
      'en',
      undefined,
      keptPagesOf(new Map([[key, { kind: 'translated', texts: ['a', 'b'] }]])),
    )
    expect(source.answered(texts)).toBeUndefined()
    expect(await source.page(1, texts, 'current', { normalized })).toEqual(
      translated,
    )
    expect(await source.get(texts)).toEqual(translated)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(
      '/api/translation',
      expect.objectContaining({ method: 'POST' }),
    )
  },
)
