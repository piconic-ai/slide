import { expect, test, vi } from 'vitest'
import { pageKeyOf, type PageKey } from './page-key'
import { translationMessages } from './prompt'
import type { StoredTranslation } from './store'
import { translatePage, type TranslationPorts } from './translate-page'

const page = {
  sentences: ['こんにちは', '世界'],
  target: 'en',
  version: 'v1',
} as const
const texts = ['Hello', 'World']
const translated = { kind: 'translated', texts }
const language = { kind: 'untranslated', reason: 'language' }
const failed = { kind: 'untranslated', reason: 'failed' }

function fakePorts() {
  const rows = new Map<string, StoredTranslation>()
  return {
    find: vi.fn(async (key: PageKey) => rows.get(JSON.stringify(key)) ?? null),
    reserve: vi.fn(async (_sentences: readonly string[]) => true),
    save: vi.fn(async (key: PageKey, value: StoredTranslation) => {
      rows.set(JSON.stringify(key), value)
    }),
    ask: vi
      .fn<TranslationPorts['ask']>()
      .mockResolvedValue(JSON.stringify({ page: 1, source: 'ja', texts })),
  }
}

// F50-AC16: D1 counts the short-term limit per author. Both limits return false here.
test('F50-AC14: Given no room left, When a page with no stored translation is asked for, Then the page stays, and the model is not asked and nothing is saved', async () => {
  const ports = fakePorts()
  ports.reserve.mockResolvedValue(false)
  expect(await translatePage(ports, page)).toEqual({
    kind: 'untranslated',
    reason: 'limit',
  })
  expect(ports.ask).not.toHaveBeenCalled()
  expect(ports.save).not.toHaveBeenCalled()
})

test('F50-AC15: Given no room left, When a page translated before is asked for, Then its stored texts come back and no room is asked for', async () => {
  const ports = fakePorts()
  ports.find.mockResolvedValue({ kind: 'translated', texts })
  ports.reserve.mockResolvedValue(false)
  expect(await translatePage(ports, page)).toEqual(translated)
  expect(ports.reserve).not.toHaveBeenCalled()
})

test('F50-AC17: Given no room left, When a page stored as untranslatable is asked for, Then the page stays and no room is asked for', async () => {
  const ports = fakePorts()
  ports.find.mockResolvedValue({ kind: 'untranslatable' })
  ports.reserve.mockResolvedValue(false)
  expect(await translatePage(ports, page)).toEqual(language)
  expect(ports.reserve).not.toHaveBeenCalled()
})

test("Given a page the reader's language rules out, When asked for, Then no room is asked for", async () => {
  const ports = fakePorts()
  expect(await translatePage(ports, { ...page, target: 'ja' })).toEqual(
    language,
  )
  expect(ports.reserve).not.toHaveBeenCalled()
})

test("Given room, When a page is translated, Then room was asked for once, with the page's sentences, before the model was asked", async () => {
  const ports = fakePorts()
  expect(await translatePage(ports, page)).toEqual(translated)
  expect(ports.reserve).toHaveBeenCalledTimes(1)
  expect(ports.reserve).toHaveBeenCalledWith(page.sentences)
  expect(ports.reserve).toHaveBeenCalledBefore(ports.ask)
})

test('Given room and a model that fails, When a page is asked for, Then room was taken and the page stays', async () => {
  const ports = fakePorts()
  ports.ask.mockRejectedValue(new Error('Model unavailable'))
  expect(await translatePage(ports, page)).toEqual(failed)
  expect(ports.reserve).toHaveBeenCalledTimes(1)
})

test('Given a Japanese page and an English reader, When translated, Then the texts the model wrote come back and are saved under the key of the page', async () => {
  const ports = fakePorts()
  expect(await translatePage(ports, page)).toEqual(translated)
  expect(ports.ask).toHaveBeenCalledWith(
    translationMessages([{ page: 1, sentences: page.sentences }], page.target),
  )
  expect(await ports.find(await pageKeyOf(page))).toEqual(translated)
})

test('F50-AC11: Given a page translated once, When the same sentences are asked for again, Then the saved texts come back and the model is not asked', async () => {
  const ports = fakePorts()
  await translatePage(ports, page)
  expect(await translatePage(ports, page)).toEqual(translated)
  expect(ports.ask).toHaveBeenCalledTimes(1)
})

test('F50-AC12: Given a page translated once, When one sentence has changed, Then the model is asked again and the new texts come back', async () => {
  const ports = fakePorts()
  await translatePage(ports, page)
  const updated = ['Hello', 'Japan']
  ports.ask.mockResolvedValue(
    JSON.stringify({ page: 1, source: 'ja', texts: updated }),
  )
  expect(
    await translatePage(ports, { ...page, sentences: ['こんにちは', '日本'] }),
  ).toEqual({
    kind: 'translated',
    texts: updated,
  })
  expect(ports.ask).toHaveBeenCalledTimes(2)
})

test('F50-AC13: Given a page translated under one version, When asked for under another version, Then the model is asked again', async () => {
  const ports = fakePorts()
  await translatePage(ports, page)
  expect(await translatePage(ports, { ...page, version: 'v2' })).toEqual(
    translated,
  )
  expect(ports.ask).toHaveBeenCalledTimes(2)
})

test('F50-AC5: Given a Japanese page and a Japanese reader, When translated, Then neither the store nor the model is asked and the page stays', async () => {
  const ports = fakePorts()
  expect(await translatePage(ports, { ...page, target: 'ja' })).toEqual(
    language,
  )
  expect(ports.find).not.toHaveBeenCalled()
  expect(ports.ask).not.toHaveBeenCalled()
  expect(ports.save).not.toHaveBeenCalled()
})

test.each([
  ['F50-AC5', "in the reader's language", 'en', 'Welcome to 東京'],
  ['F50-AC6', 'neither Japanese nor English', 'other', '欢迎'],
])(
  '%s: Given a page the model says is %s, When translated, Then the page stays, and the next time the model is not asked',
  async (_id, _description, source, sentence) => {
    const ports = fakePorts()
    const input = { ...page, sentences: [sentence] }
    ports.ask.mockResolvedValue(JSON.stringify({ page: 1, source, texts: [] }))
    expect(await translatePage(ports, input)).toEqual(language)
    expect(ports.save).toHaveBeenCalledWith(await pageKeyOf(input), {
      kind: 'untranslatable',
    })
    expect(await translatePage(ports, input)).toEqual(language)
    expect(ports.ask).toHaveBeenCalledTimes(1)
  },
)

test('F50-AC18: Given a model that cannot be reached, When translated, Then the page stays and nothing is saved', async () => {
  const ports = fakePorts()
  ports.ask.mockRejectedValue(new Error('Model unavailable'))
  expect(await translatePage(ports, page)).toEqual(failed)
  expect(ports.save).not.toHaveBeenCalled()
})

test('F50-AC18: Given a model that answers with the wrong number of texts, When translated, Then the page stays and nothing is saved, so the next request asks again', async () => {
  const ports = fakePorts()
  ports.ask.mockResolvedValueOnce(
    JSON.stringify({ page: 1, source: 'ja', texts: [] }),
  )
  expect(await translatePage(ports, page)).toEqual(failed)
  expect(ports.save).not.toHaveBeenCalled()
  expect(await translatePage(ports, page)).toEqual(translated)
  expect(ports.ask).toHaveBeenCalledTimes(2)
})

test('F50-AC197: Given a single page, When the answer ends with one backslash before LF, Then the translation is returned and saved', async () => {
  const ports = fakePorts()
  const line = JSON.stringify({ page: 1, source: 'ja', texts })
  ports.ask.mockResolvedValue(line + '\\\n')
  expect(await translatePage(ports, page)).toStrictEqual(translated)
  expect(await ports.find(await pageKeyOf(page))).toStrictEqual(translated)
})

test('F50-AC18: Given invalid lines and duplicate answers, When translated, Then only the first valid answer is returned and saved', async () => {
  const ports = fakePorts()
  ports.ask.mockResolvedValue(
    [
      'invalid',
      JSON.stringify({ page: 2, source: 'ja', texts: ['Wrong', 'Page'] }),
      JSON.stringify({ page: 1, source: 'en', texts }),
      JSON.stringify({ page: 1, source: 'ja', texts }),
      JSON.stringify({ page: 1, source: 'other', texts: [] }),
    ].join('\n'),
  )
  expect(await translatePage(ports, page)).toStrictEqual(translated)
  expect(ports.save).toHaveBeenCalledExactlyOnceWith(
    await pageKeyOf(page),
    translated,
  )
})

test('Given a store that cannot save, When translated, Then the translation still comes back', async () => {
  const ports = fakePorts()
  ports.save.mockRejectedValue(new Error('Store unavailable'))
  expect(await translatePage(ports, page)).toEqual(translated)
  expect(ports.save).toHaveBeenCalledTimes(1)
})

test('Given a store that cannot be read, When translated, Then the failure reaches the caller and neither the model nor the store is asked to write', async () => {
  const ports = fakePorts()
  ports.find.mockRejectedValue(new Error('Store unavailable'))
  await expect(translatePage(ports, page)).rejects.toThrow('Store unavailable')
  expect(ports.ask).not.toHaveBeenCalled()
  expect(ports.save).not.toHaveBeenCalled()
})

test('Given an English page and a Japanese reader, When translated, Then the model is asked for Japanese and its answer is checked against Japanese', async () => {
  const ports = fakePorts()
  const sentences = ['Hello', 'World']
  ports.ask.mockResolvedValue(
    JSON.stringify({ page: 1, source: 'en', texts: ['こんにちは', '世界'] }),
  )
  expect(
    await translatePage(ports, { ...page, sentences, target: 'ja' }),
  ).toEqual({
    kind: 'translated',
    texts: ['こんにちは', '世界'],
  })
  expect(ports.ask).toHaveBeenCalledWith(
    translationMessages([{ page: 1, sentences }], 'ja'),
  )
})

test.each([['Only one'], ['One', 'Two', 'Three']])(
  'F50-AC18: Given a page of %j sentences, When the model answers with as many texts, Then they come back, and one text less fails (count is the number of sentences)',
  async (...sentences) => {
    const ports = fakePorts()
    const write = (answer: readonly string[]) =>
      JSON.stringify({ page: 1, source: 'en', texts: answer })
    const answers = sentences.map((sentence) => `JA: ${sentence}`)
    ports.ask.mockResolvedValueOnce(write(answers.slice(1)))
    expect(
      await translatePage(ports, { ...page, sentences, target: 'ja' }),
    ).toEqual(failed)
    ports.ask.mockResolvedValueOnce(write(answers))
    expect(
      await translatePage(ports, { ...page, sentences, target: 'ja' }),
    ).toEqual({ kind: 'translated', texts: answers })
  },
)

test.each([
  ['Sorry, I cannot help'],
  [JSON.stringify({ page: 1, source: 'ja', texts: 'x' })],
  [''],
  [JSON.stringify({ source: 'ja', texts })],
  [JSON.stringify({ page: 2, source: 'ja', texts })],
  [JSON.stringify({ page: 1, source: 'en', texts })],
])(
  'F50-AC18: Given a model that answers %j, When translated, Then the page stays and nothing is saved',
  async (answer) => {
    const ports = fakePorts()
    ports.ask.mockResolvedValue(answer)
    expect(await translatePage(ports, page)).toEqual(failed)
    expect(ports.save).not.toHaveBeenCalled()
  },
)

test('Given a limit ledger that cannot be reached, When translated, Then the failure reaches the caller and neither the model nor the store is asked to write', async () => {
  const ports = fakePorts()
  ports.reserve.mockRejectedValue(new Error('Ledger unavailable'))
  await expect(translatePage(ports, page)).rejects.toThrow('Ledger unavailable')
  expect(ports.ask).not.toHaveBeenCalled()
  expect(ports.save).not.toHaveBeenCalled()
})
