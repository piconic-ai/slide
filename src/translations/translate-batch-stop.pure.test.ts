import { expect, test, vi } from 'vitest'
import { translateBatch, type BatchPorts } from './translate-batch'

const first = { page: 1, sentences: ['原文一'] }
const second = { page: 2, sentences: ['原文二'] }
const stored = { kind: 'translated', texts: ['One'] } as const
const translated = { ...stored, page: 1, source: 'ja' }

function setup(pages = [first, second]) {
  let stopped = false
  const stop = () => {
    stopped = true
  }
  const gate = Promise.withResolvers<void>()
  const closed = vi.fn()
  const readSecond = vi.fn()
  const ports = {
    find: vi.fn<BatchPorts['find']>().mockResolvedValue(null),
    reserve: vi.fn<BatchPorts['reserve']>().mockResolvedValue(true),
    save: vi.fn<BatchPorts['save']>().mockResolvedValue(undefined),
    askStream: vi.fn<BatchPorts['askStream']>(async function* () {
      try {
        yield '{"page":1,"source":"ja","texts":["One"]}\n'
        readSecond()
        await gate.promise
        yield '{"page":2,"source":"ja","texts":["Two"]}\n'
      } finally {
        closed()
      }
    }),
  }
  const batch = translateBatch(ports, {
    pages,
    target: 'en',
    version: 'v1',
    stopped: () => stopped,
  })
  return { ports, batch, stop, gate, closed, readSecond }
}

test('F50-AC204: Given a disconnected reader, When the batch starts, Then no work starts', async () => {
  const { ports, batch, stop } = setup()
  stop()
  expect(await Array.fromAsync(batch)).toEqual([])
  for (const port of Object.values(ports)) expect(port).not.toHaveBeenCalled()
})

test('F50-AC204: Given a stored page, When the reader leaves after it arrives, Then no more pages are sent or looked up', async () => {
  const { ports, batch, stop } = setup([first, { ...first, page: 3 }, second])
  ports.find.mockResolvedValueOnce(stored)
  const reader = batch[Symbol.asyncIterator]()
  expect((await reader.next()).value).toEqual(translated)
  stop()
  expect((await reader.next()).done).toBe(true)
  expect(ports.find).toHaveBeenCalledTimes(1)
  expect(ports.reserve).not.toHaveBeenCalled()
  expect(ports.askStream).not.toHaveBeenCalled()
})

test('F50-AC234: Given a pending lookup, When the deadline passes, Then its result is discarded', async () => {
  const { ports, batch, stop } = setup()
  ports.find.mockImplementationOnce(async () => {
    stop()
    return stored
  })
  expect(await Array.fromAsync(batch)).toEqual([])
  expect(ports.find).toHaveBeenCalledTimes(1)
  expect(ports.reserve).not.toHaveBeenCalled()
})

test.each([true, false])(
  'F50-AC234: Given a first reservation returning %s, When the deadline passes during it, Then no outcome or further work follows',
  async (accepted) => {
    const { ports, batch, stop } = setup()
    ports.reserve.mockImplementationOnce(async () => {
      stop()
      return accepted
    })
    expect(await Array.fromAsync(batch)).toEqual([])
    expect(ports.reserve).toHaveBeenCalledExactlyOnceWith(first.sentences)
    expect(ports.askStream).not.toHaveBeenCalled()
  },
)

test('F50-AC204: Given one saved answer, When the reader disconnects, Then the stream closes before the next read without reporting failure', async () => {
  const { ports, batch, stop, closed, readSecond } = setup()
  const reader = batch[Symbol.asyncIterator]()
  expect((await reader.next()).value).toEqual(translated)
  expect(ports.save.mock.calls.map(([, value]) => value)).toEqual([stored])
  stop()
  expect((await reader.next()).done).toBe(true)
  expect(readSecond).not.toHaveBeenCalled()
  expect(closed).toHaveBeenCalledOnce()
})

test('F50-AC234: Given a pending read, When the next answer arrives after the deadline, Then it is neither saved nor sent', async () => {
  const { ports, batch, stop, gate, closed, readSecond } = setup()
  const pending = Array.fromAsync(batch)
  await expect.poll(() => readSecond.mock.calls.length).toBe(1)
  stop()
  gate.resolve()
  expect(await pending).toEqual([translated])
  expect(ports.save).toHaveBeenCalledOnce()
  expect(closed).toHaveBeenCalledOnce()
})

test('F50-AC204: Given a broken line, When the reader disconnects during the read, Then no further piece is requested', async () => {
  const { ports, batch, stop, readSecond } = setup()
  ports.askStream.mockImplementationOnce(async function* () {
    stop()
    yield '{\n'
    readSecond()
  })
  expect(await Array.fromAsync(batch)).toEqual([])
  expect(readSecond).not.toHaveBeenCalled()
  expect(ports.save).not.toHaveBeenCalled()
})

test('F50-AC204: Given the last line has no trailing newline, When the reader leaves right after its piece, Then it is neither saved nor sent', async () => {
  const { ports, batch, stop } = setup([first])
  ports.askStream.mockImplementationOnce(async function* () {
    yield '{"page":1,"source":"ja","texts":["One"]}'
    stop()
  })
  expect(await Array.fromAsync(batch)).toEqual([])
  expect(ports.save).not.toHaveBeenCalled()
})

test('F50-AC234: Given a pending save, When the deadline passes, Then the batch waits for the save and sends nothing', async () => {
  const { ports, batch, stop, closed, readSecond } = setup()
  const saving = Promise.withResolvers<void>()
  const events: string[] = []
  ports.save.mockImplementationOnce(async () => {
    await saving.promise
    events.push('saved')
  })
  closed.mockImplementation(() => events.push('closed'))
  const pending = Array.fromAsync(batch)
  await expect.poll(() => ports.save.mock.calls.length).toBe(1)
  stop()
  saving.resolve()
  expect(await pending).toEqual([])
  expect(events).toEqual(['saved', 'closed'])
  expect(readSecond).not.toHaveBeenCalled()
})

test('F50-AC204: Given an open stream, When the consumer breaks after one answer, Then the upstream iterator closes', async () => {
  const { batch, closed, readSecond } = setup()
  for await (const answer of batch) {
    expect(answer).toEqual(translated)
    break
  }
  expect(closed).toHaveBeenCalledOnce()
  expect(readSecond).not.toHaveBeenCalled()
})
