import { expect, test, vi } from 'vitest'
import type { TranslationPorts } from './translate-page'
import { eventOf, translatePages, type PageOutcome } from './translate-pages'

const first = { page: 5, sentences: ['最初'] }
const second = { page: 2, sentences: ['次'] }
const input = {
  pages: [first, second],
  target: 'en',
  version: 'v1',
  stopped: () => false,
} as const
const one = { ...input, pages: [first] }
const translated = {
  page: 5,
  kind: 'translated',
  source: 'ja',
  texts: ['First'],
} as const
const next = { ...translated, page: 2, texts: ['Next'] }
const failed = { page: 5, kind: 'failed', reason: 'failed' } as const
const skipped = { page: 5, kind: 'skipped' } as const

function answer(text: string) {
  return JSON.stringify({ page: 1, source: 'ja', texts: [text] })
}

function fakePorts() {
  return {
    find: vi.fn<TranslationPorts['find']>().mockResolvedValue(null),
    reserve: vi.fn<TranslationPorts['reserve']>().mockResolvedValue(true),
    ask: vi.fn<TranslationPorts['ask']>().mockResolvedValue(answer('Next')),
    save: vi.fn<TranslationPorts['save']>().mockResolvedValue(undefined),
  }
}

test('F50-AC197: Given two pages out of numerical order, When both translate, Then each result keeps its number and requested order', async () => {
  const ports = fakePorts()
  ports.ask.mockResolvedValueOnce(answer('First'))
  expect(await Array.fromAsync(translatePages(ports, input))).toStrictEqual([
    translated,
    next,
  ])
})

test('F50-AC197: Given two pending answers, When only the first arrives, Then its page is readable before the second answer', async () => {
  const ports = fakePorts()
  const a = Promise.withResolvers<string>()
  const b = Promise.withResolvers<string>()
  const started = Promise.withResolvers<void>()
  const waiting = Promise.withResolvers<void>()
  ports.ask
    .mockImplementationOnce(() => {
      started.resolve()
      return a.promise
    })
    .mockImplementationOnce(() => {
      waiting.resolve()
      return b.promise
    })
  const reader = translatePages(ports, input)[Symbol.asyncIterator]()
  const result = reader.next()
  await started.promise
  a.resolve(answer('First'))
  expect(await result).toStrictEqual({ done: false, value: translated })
  expect(ports.ask).toHaveBeenCalledTimes(1)
  const received = vi.fn()
  const pending = reader.next().then(received)
  await waiting.promise
  expect(received).not.toHaveBeenCalled()
  b.resolve(answer('Next'))
  await pending
  expect(received).toHaveBeenCalledExactlyOnceWith({ done: false, value: next })
  expect((await reader.next()).done).toBe(true)
})

test.each(['find', 'reserve', 'ask'] as const)(
  'F50-AC197: Given a rejected %s, When processing two pages, Then only the first fails and no exception details escape',
  async (port) => {
    const ports = fakePorts()
    ports[port].mockRejectedValueOnce(new Error('private'))
    expect(await Array.fromAsync(translatePages(ports, input))).toStrictEqual([
      failed,
      next,
    ])
  },
)

test('F50-AC197: Given two valid translations, When the first save fails, Then both pages arrive translated without exception details', async () => {
  const ports = fakePorts()
  ports.ask.mockResolvedValueOnce(answer('First'))
  ports.save.mockRejectedValueOnce(new Error('private'))
  expect(await Array.fromAsync(translatePages(ports, input))).toStrictEqual([
    translated,
    next,
  ])
  expect(ports.save).toHaveBeenCalledTimes(2)
})

test('F50-AC197: Given a malformed answer, When the next page translates, Then only the first fails', async () => {
  const ports = fakePorts()
  ports.ask.mockResolvedValueOnce('not JSON')
  expect(await Array.fromAsync(translatePages(ports, input))).toStrictEqual([
    failed,
    next,
  ])
})

test('F50-AC197: Given no budget, When reservation is denied, Then the failure is a limit and the model is not called', async () => {
  const ports = fakePorts()
  ports.reserve.mockResolvedValue(false)
  expect(await Array.fromAsync(translatePages(ports, one))).toStrictEqual([
    { ...failed, reason: 'limit' },
  ])
  expect(ports.ask).not.toHaveBeenCalled()
})

test('F50-AC197: Given Japanese text for a Japanese reader, When translating, Then the page is skipped without lookup, reservation or model call', async () => {
  const ports = fakePorts()
  const pages = translatePages(ports, { ...one, target: 'ja' })
  expect(await Array.fromAsync(pages)).toStrictEqual([skipped])
  expect(ports.find).not.toHaveBeenCalled()
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.ask).not.toHaveBeenCalled()
})

test('F50-AC197: Given a saved translation and a saved exclusion, When requested, Then both are reused without a reservation or model call', async () => {
  const ports = fakePorts()
  ports.find
    .mockResolvedValueOnce({ kind: 'translated', texts: ['First'] })
    .mockResolvedValueOnce({ kind: 'untranslatable' })
  expect(await Array.fromAsync(translatePages(ports, input))).toStrictEqual([
    translated,
    { ...skipped, page: 2 },
  ])
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.ask).not.toHaveBeenCalled()
})

test('F50-AC197: Given a stored translation with a whitespace-only sentence, When both pages are read, Then only that page fails without a model call', async () => {
  const ports = fakePorts()
  ports.find
    .mockResolvedValueOnce({ kind: 'translated', texts: ['First', '  '] })
    .mockResolvedValueOnce({ kind: 'translated', texts: ['Next'] })
  const pages = [{ ...first, sentences: ['最初', '続き'] }, second]
  const results = translatePages(ports, { ...input, pages })
  expect(await Array.fromAsync(results)).toStrictEqual([failed, next])
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.ask).not.toHaveBeenCalled()
})

test.each([{ texts: [] }, { texts: ['First', 'Extra'] }])(
  'F50-AC197: Given mismatched stored texts $texts, When read, Then only that page fails without retry',
  async ({ texts }) => {
    const ports = fakePorts()
    ports.find.mockResolvedValueOnce({ kind: 'translated', texts })
    expect(await Array.fromAsync(translatePages(ports, input))).toStrictEqual([
      failed,
      next,
    ])
    expect(ports.reserve).toHaveBeenCalledExactlyOnceWith(second.sentences)
    expect(ports.ask).toHaveBeenCalledTimes(1)
  },
)

test('F50-AC204: Given a stop after one result, When reading further, Then the next page never starts', async () => {
  const ports = fakePorts()
  ports.ask.mockResolvedValueOnce(answer('First'))
  const results: PageOutcome[] = []
  const stopped = () => results.length > 0
  for await (const result of translatePages(ports, { ...input, stopped })) {
    results.push(result)
  }
  expect(results).toStrictEqual([translated])
  expect(ports.find).toHaveBeenCalledTimes(1)
  expect(ports.ask).toHaveBeenCalledTimes(1)
})

test.each(['find', 'reserve', 'ask'] as const)(
  'F50-AC204: Given a stop during %s, When work resumes, Then no further reservation, model call or result follows',
  async (port) => {
    const ports = fakePorts()
    const stopped = () => ports[port].mock.calls.length > 0
    const results = translatePages(ports, { ...input, stopped })
    expect(await Array.fromAsync(results)).toEqual([])
    expect(ports.find).toHaveBeenCalledTimes(1)
    expect(ports.reserve).toHaveBeenCalledTimes(port === 'find' ? 0 : 1)
    expect(ports.ask).toHaveBeenCalledTimes(port === 'ask' ? 1 : 0)
  },
)

test('F50-AC197: Given translated and skipped outcomes, When creating events, Then each retains only its known source and available texts', () => {
  expect(eventOf(translated)).toStrictEqual({
    event: 'page',
    page: 5,
    status: 'translated',
    source: 'ja',
    texts: ['First'],
  })
  const event = { event: 'page', page: 5, status: 'skipped' }
  expect(eventOf(skipped)).toStrictEqual(event)
  expect(eventOf({ ...skipped, source: 'other' })).toStrictEqual({
    ...event,
    source: 'other',
  })
})

test.each(['limit', 'failed'] as const)(
  'F50-AC197: Given a %s failure, When creating an event, Then its reason stays private',
  (reason) => {
    expect(eventOf({ ...failed, reason })).toStrictEqual({
      event: 'page',
      page: 5,
      status: 'failed',
    })
  },
)
