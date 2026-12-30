import { expect, test, vi } from 'vitest'
import { pageKeyOf } from './page-key'
import type { ChatMessage } from './prompt'
import type { StreamPage } from './stream-caps'
import { translateBatch, type BatchPorts } from './translate-batch'

const input = {
  target: 'en',
  version: 'v1',
  stopped: () => false,
} as const

function original(page: number) {
  return { page, sentences: [`原文${page}`] }
}

const three = original(3)
const four = original(4)
const five = original(5)
const pages = [three, four, five]
const twins = [original(2), { ...original(2), page: 7 }]
const stored = { kind: 'translated', texts: ['Saved'] } as const

function translated(page: number, text = `Page ${page}`) {
  return { page, kind: 'translated', source: 'ja', texts: [text] }
}

function failed(page: number, reason = 'failed') {
  return { page, kind: 'failed', reason }
}

function requested(messages: readonly ChatMessage[]): number[] {
  const user = messages.find(({ role }) => role === 'user')!
  const body: { pages: { page: number }[] } = JSON.parse(user.content)
  return body.pages.map(({ page }) => page)
}

function line(page: number) {
  return JSON.stringify({ page, source: 'ja', texts: [`Page ${page}`] })
}

function fakePorts(answer = line, gate?: Promise<void>) {
  return {
    find: vi.fn<BatchPorts['find']>().mockResolvedValue(null),
    reserve: vi.fn<BatchPorts['reserve']>().mockResolvedValue(true),
    save: vi.fn<BatchPorts['save']>().mockResolvedValue(undefined),
    askStream: vi.fn<BatchPorts['askStream']>(async function* (messages) {
      if (gate) await gate
      for (const page of requested(messages)) yield answer(page) + '\n'
    }),
  }
}

function expectAsked(ports: ReturnType<typeof fakePorts>, numbers: number[]) {
  expect(ports.askStream).toHaveBeenCalledTimes(1)
  expect(requested(ports.askStream.mock.calls[0][0])).toEqual(numbers)
}

function collect(ports: BatchPorts, pages: readonly StreamPage[]) {
  return Array.fromAsync(translateBatch(ports, { ...input, pages }))
}

test('F50-AC203: Given all pages are stored, When read, Then only stored translations arrive', async () => {
  const ports = fakePorts()
  ports.find.mockResolvedValue(stored)
  expect(await collect(ports, pages)).toStrictEqual([
    translated(3, 'Saved'),
    translated(4, 'Saved'),
    translated(5, 'Saved'),
  ])
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.askStream).not.toHaveBeenCalled()
  expect(ports.save).not.toHaveBeenCalled()
})

test('F50-AC203: Given only page 4 is stored, When the model waits, Then 4 arrives before 3 and 5 are translated together', async () => {
  const gate = Promise.withResolvers<void>()
  const ports = fakePorts(line, gate.promise)
  ports.find.mockResolvedValueOnce(null).mockResolvedValueOnce(stored)
  const batch = translateBatch(ports, { ...input, pages })
  const reader = batch[Symbol.asyncIterator]()
  expect(await reader.next()).toStrictEqual({
    done: false,
    value: translated(4, 'Saved'),
  })
  expect(ports.reserve).not.toHaveBeenCalled()
  const next = reader.next()
  await expect.poll(() => ports.askStream.mock.calls.length).toBe(1)
  expectAsked(ports, [3, 5])
  gate.resolve()
  expect(await next).toStrictEqual({ done: false, value: translated(3) })
  expect(await reader.next()).toStrictEqual({
    done: false,
    value: translated(5),
  })
  expect((await reader.next()).done).toBe(true)
})

test('F50-AC203: Given a stored exclusion, When read twice in one batch, Then both pages skip without another decision', async () => {
  const ports = fakePorts()
  ports.find.mockResolvedValue({ kind: 'untranslatable' })
  expect(await collect(ports, twins)).toStrictEqual([
    { page: 2, kind: 'skipped' },
    { page: 7, kind: 'skipped' },
  ])
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.askStream).not.toHaveBeenCalled()
})

test('F50-AC11: Given identical sentences on pages 2 and 7, When translated, Then both share one lookup, reservation, answer and save', async () => {
  const ports = fakePorts()
  expect(await collect(ports, twins)).toStrictEqual([
    translated(2),
    translated(7, 'Page 2'),
  ])
  expect(ports.find).toHaveBeenCalledTimes(1)
  expect(ports.reserve).toHaveBeenCalledTimes(1)
  expectAsked(ports, [2])
  expect(ports.save).toHaveBeenCalledTimes(1)
})

test('F50-AC229: Given room for one page, When pages are reserved in reader order, Then only the first translates', async () => {
  const ports = fakePorts()
  ports.reserve.mockResolvedValue(false).mockResolvedValueOnce(true)
  const ordered = [five, three, four]
  expect(await collect(ports, ordered)).toStrictEqual([
    failed(3, 'limit'),
    failed(4, 'limit'),
    translated(5),
  ])
  expect(ports.reserve.mock.calls).toEqual(ordered.map((p) => [p.sentences]))
  expectAsked(ports, [5])
})

test('F50-AC14: Given no budget, When every reservation is refused, Then all pages hit the limit without a model call', async () => {
  const ports = fakePorts()
  ports.reserve.mockResolvedValue(false)
  expect(await collect(ports, [...twins, three])).toStrictEqual([
    failed(2, 'limit'),
    failed(7, 'limit'),
    failed(3, 'limit'),
  ])
  expect(ports.askStream).not.toHaveBeenCalled()
})

test('F50-AC229: Given only the middle reservation is refused, When translating, Then both neighbors share one call', async () => {
  const ports = fakePorts()
  ports.reserve.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  expect(await collect(ports, pages)).toStrictEqual([
    failed(4, 'limit'),
    translated(3),
    translated(5),
  ])
  expectAsked(ports, [3, 5])
})

test('F50-AC197: Given a page in the target language, When mixed with another, Then it skips even the lookup', async () => {
  const ports = fakePorts()
  const english = { page: 4, sentences: ['Already English'] }
  expect(await collect(ports, [three, english])).toStrictEqual([
    { page: 4, kind: 'skipped' },
    translated(3),
  ])
  // With the page that the words are of (F50-AC288).
  expect(ports.find).toHaveBeenCalledExactlyOnceWith(
    await pageKeyOf({ ...input, ...three }),
    [3],
  )
  expect(ports.reserve).toHaveBeenCalledExactlyOnceWith(three.sentences)
  expectAsked(ports, [3])
})

test('F50-AC197: Given a model exclusion, When saved, Then the reader gets the detected source and the store gets only the exclusion', async () => {
  const ports = fakePorts((page) =>
    JSON.stringify({ page, source: 'other', texts: [] }),
  )
  expect(await collect(ports, [three])).toStrictEqual([
    { page: 3, kind: 'skipped', source: 'other' },
  ])
  expect(ports.save).toHaveBeenCalledExactlyOnceWith(
    await pageKeyOf({ ...input, ...three }),
    { kind: 'untranslatable' },
    [3],
  )
})

test('F50-AC197: Given a broken line, When the stream ends, Then only valid answers are saved and the missing page fails', async () => {
  const ports = fakePorts((page) => (page === 4 ? '{' : line(page)))
  expect(await collect(ports, pages)).toStrictEqual([
    translated(3),
    translated(5),
    failed(4),
  ])
  expect(ports.save.mock.calls.map(([key]) => key)).toEqual([
    await pageKeyOf({ ...input, ...three }),
    await pageKeyOf({ ...input, ...five }),
  ])
})

test.each([
  { problem: 'no texts', texts: [] },
  { problem: 'one extra text', texts: ['One', 'Two'] },
  { problem: 'only whitespace', texts: [' \t　'] },
])(
  'F50-AC197: Given stored translations with $problem, When reused, Then every matching page fails without a new request',
  async ({ texts }) => {
    const ports = fakePorts()
    ports.find.mockResolvedValue({ kind: 'translated', texts })
    expect(await collect(ports, twins)).toStrictEqual([failed(2), failed(7)])
    expect(ports.reserve).not.toHaveBeenCalled()
    expect(ports.askStream).not.toHaveBeenCalled()
    expect(ports.save).not.toHaveBeenCalled()
  },
)

test('F50-AC18: Given a lookup exception, When other pages remain, Then only the affected group fails without reservation', async () => {
  const ports = fakePorts()
  ports.find.mockRejectedValueOnce(new Error('private'))
  expect(await collect(ports, [...twins, three])).toStrictEqual([
    failed(2),
    failed(7),
    translated(3),
  ])
  expect(ports.reserve).toHaveBeenCalledExactlyOnceWith(three.sentences)
  expectAsked(ports, [3])
})

test('F50-AC18: Given a reservation exception, When the next page fits, Then it translates and the first reports failure', async () => {
  const ports = fakePorts()
  ports.reserve.mockRejectedValueOnce(new Error('private'))
  expect(await collect(ports, [three, four])).toStrictEqual([
    failed(3),
    translated(4),
  ])
  expect(ports.reserve).toHaveBeenNthCalledWith(2, four.sentences)
  expectAsked(ports, [4])
})

test('F50-AC18: Given a save exception, When another answer arrives, Then both translations arrive and the second save runs', async () => {
  const ports = fakePorts()
  ports.save.mockRejectedValueOnce(new Error('private'))
  expect(await collect(ports, [three, four])).toStrictEqual([
    translated(3),
    translated(4),
  ])
  expect(ports.save).toHaveBeenNthCalledWith(
    2,
    await pageKeyOf({ ...input, ...four }),
    { kind: 'translated', texts: ['Page 4'] },
    [4],
  )
})

test('F50-AC18: Given an immediate model exception, When asked once, Then all reserved pages fail without saving', async () => {
  const ports = fakePorts(() => {
    throw new Error('private')
  })
  expect(await collect(ports, pages)).toStrictEqual([
    failed(3),
    failed(4),
    failed(5),
  ])
  expectAsked(ports, [3, 4, 5])
  expect(ports.save).not.toHaveBeenCalled()
})

test('F50-AC195: Given pages 3 and 5, When 5 answers first, Then 5 arrives before 3', async () => {
  const ports = fakePorts((page) => line(page === 3 ? 5 : 3))
  expect(await collect(ports, [three, five])).toStrictEqual([
    translated(5),
    translated(3),
  ])
  expectAsked(ports, [3, 5])
})

test('F50-AC203: Given a pending save, When a translation is ready, Then it arrives only after the save finishes', async () => {
  const ports = fakePorts()
  const gate = Promise.withResolvers<void>()
  ports.save.mockReturnValueOnce(gate.promise)
  const received = vi.fn()
  const pending = Array.fromAsync(
    translateBatch(ports, { ...input, pages: [three] }),
    received,
  )
  await expect.poll(() => ports.save.mock.calls.length).toBe(1)
  expect(received).not.toHaveBeenCalled()
  gate.resolve()
  await pending
  expect(received).toHaveBeenCalledExactlyOnceWith(translated(3), 0)
})

test('Given five distinct pages, When translated together, Then one call saves five keys independent of page numbers', async () => {
  const ports = fakePorts()
  const batch = [1, 2, 3, 4, 5].map(original)
  await collect(ports, batch)
  expectAsked(ports, [1, 2, 3, 4, 5])
  const keys = await Promise.all(
    batch.map(({ sentences }) => pageKeyOf({ ...input, sentences })),
  )
  expect(ports.save.mock.calls.map(([key]) => key)).toStrictEqual(keys)
})

test('Given an empty batch, When read, Then there are no outcomes or calls', async () => {
  const ports = fakePorts()
  expect(await collect(ports, [])).toEqual([])
  for (const port of Object.values(ports)) expect(port).not.toHaveBeenCalled()
})

test('Given a stop during lookup, When another group remains, Then no further lookup or reservation starts', async () => {
  const ports = fakePorts()
  const stopped = () => ports.find.mock.calls.length > 0
  await Array.fromAsync(translateBatch(ports, { ...input, pages, stopped }))
  expect(ports.find).toHaveBeenCalledTimes(1)
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.askStream).not.toHaveBeenCalled()
})

test.each([1, 3])(
  'Given a stop after %i reservations, When the batch advances, Then no further reservation or model call starts',
  async (count) => {
    const ports = fakePorts()
    const stopped = () => ports.reserve.mock.calls.length === count
    await Array.fromAsync(translateBatch(ports, { ...input, pages, stopped }))
    expect(ports.reserve).toHaveBeenCalledTimes(count)
    expect(ports.askStream).not.toHaveBeenCalled()
  },
)

test('F50-AC195 F50-AC197: Given pages 5 and 3, When only the first line arrives, Then page 5 is readable before page 3', async () => {
  const ports = fakePorts()
  const gate = Promise.withResolvers<void>()
  ports.askStream.mockImplementationOnce(async function* () {
    yield line(5) + '\n'
    await gate.promise
    yield line(3)
  })
  const batch = translateBatch(ports, { ...input, pages: [five, three] })
  const reader = batch[Symbol.asyncIterator]()
  expect(await reader.next()).toStrictEqual({
    done: false,
    value: translated(5),
  })
  expectAsked(ports, [5, 3])
  gate.resolve()
  expect(await reader.next()).toStrictEqual({
    done: false,
    value: translated(3),
  })
  expect((await reader.next()).done).toBe(true)
})

test('F50-AC18 F50-AC197: Given one valid line for the second page, When the stream throws, Then only the first fails without exception details', async () => {
  const ports = fakePorts()
  ports.askStream.mockImplementationOnce(async function* () {
    yield line(4) + '\n'
    throw new Error('private')
  })
  expect(await collect(ports, [three, four])).toStrictEqual([
    translated(4),
    failed(3),
  ])
  expectAsked(ports, [3, 4])
})

test('F50-AC197: Given Japanese text for a Japanese reader, When translating, Then no lookup, reservation or model call is needed', async () => {
  const ports = fakePorts()
  const batch = translateBatch(ports, {
    ...input,
    target: 'ja',
    pages: [three],
  })
  expect(await Array.fromAsync(batch)).toStrictEqual([
    { page: 3, kind: 'skipped' },
  ])
  for (const port of Object.values(ports)) expect(port).not.toHaveBeenCalled()
})

test('F50-AC203: Given a stored translation and exclusion, When read together, Then both are reused without a reservation or model call', async () => {
  const ports = fakePorts()
  ports.find
    .mockResolvedValueOnce(stored)
    .mockResolvedValueOnce({ kind: 'untranslatable' })
  expect(await collect(ports, [three, four])).toStrictEqual([
    translated(3, 'Saved'),
    { page: 4, kind: 'skipped' },
  ])
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.askStream).not.toHaveBeenCalled()
})

test('F50-AC197: Given one blank sentence in a stored translation, When another stored page is valid, Then only the first fails without a model call', async () => {
  const ports = fakePorts()
  ports.find
    .mockResolvedValueOnce({ kind: 'translated', texts: ['First', '  '] })
    .mockResolvedValueOnce(stored)
  const first = { ...three, sentences: ['最初', '続き'] }
  expect(await collect(ports, [first, four])).toStrictEqual([
    failed(3),
    translated(4, 'Saved'),
  ])
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.askStream).not.toHaveBeenCalled()
})

test.each([{ texts: [] }, { texts: ['First', 'Extra'] }])(
  'F50-AC197: Given mismatched stored texts $texts, When another page is missing, Then only the missing page is requested',
  async ({ texts }) => {
    const ports = fakePorts()
    ports.find.mockResolvedValueOnce({ kind: 'translated', texts })
    expect(await collect(ports, [three, four])).toStrictEqual([
      failed(3),
      translated(4),
    ])
    expect(ports.reserve).toHaveBeenCalledExactlyOnceWith(four.sentences)
    expectAsked(ports, [4])
  },
)
