// The stand-in follows the CLI trial. Passing here does not show that the
// Workers AI binding streams the same events or that Workers AI itself works.
import { expect, test, vi } from 'vitest'
import { TRANSLATION_CALL_OPTIONS, TRANSLATION_MODEL } from './prompt'
import { askWorkersAiStream, parseGateway } from './workers-ai-client'

const messages = [{ role: 'user', content: 'Hello' }] as const
const direct = parseGateway(undefined)
const encoder = new TextEncoder()
const failure = new Error('Workers AI stream failed')

function event(value: unknown) {
  return 'data: ' + JSON.stringify(value) + '\n\n'
}

const usage = { total_tokens: 42 }

function chunk(delta: unknown) {
  return event({
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: null }],
    usage,
  })
}

const metadata =
  chunk({ role: 'assistant', content: '' }) +
  chunk({ reasoning: 'We', reasoning_content: 'We' }) +
  chunk({ reasoning_content: 'think' }) +
  chunk({}) +
  event({ choices: [], usage }) +
  event({ usage })
const pieces = [
  '{"',
  'page',
  '":2,"source":"en","texts":["こんにちは"]}',
  '\n',
  '{"page":1,"source":"en","texts":["世界"]}',
]
const done = 'data: [DONE]\n\n'
const body = pieces.map((content) => chunk({ content })).join('')
const sample = metadata + body + done
const bytes = encoder.encode(sample)

function splitAt(offset: number) {
  return [bytes.slice(0, offset), bytes.slice(offset)]
}

function stream(...parts: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part)
      controller.close()
    },
  })
}

function ask(answer: unknown) {
  return askWorkersAiStream({ run: async () => answer }, direct)(messages)
}

async function collect(answer: AsyncIterable<string>) {
  const result: string[] = []
  for await (const piece of answer) result.push(piece)
  return result
}

test.each([
  { split: 'one chunk', parts: [bytes] },
  {
    split: 'one byte at a time',
    parts: Array.from(bytes, (b) => Uint8Array.of(b)),
  },
  {
    split: 'inside a Japanese character',
    parts: splitAt(bytes.indexOf(0xe3) + 1),
  },
  { split: 'inside a data line', parts: splitAt(metadata.length + 12) },
])(
  'F50-AC195: Given SSE delivered $split, When read, Then only the two JSON lines arrive in the original pieces',
  async ({ parts }) => {
    const result = await collect(ask(stream(...parts)))
    expect(result).toEqual(pieces)
    expect(result.join('')).toBe(
      '{"page":2,"source":"en","texts":["こんにちは"]}\n{"page":1,"source":"en","texts":["世界"]}',
    )
  },
)

test('F50-AC195: Given SSE fields and comments, When read, Then only data contributes text', async () => {
  const fields = 'event: message\nid: 7\nretry: 1000\n: keep-alive\n'
  const answer = stream(encoder.encode(metadata + fields + body + done))
  await expect(collect(ask(answer))).resolves.toEqual(pieces)
})

test('F50-AC195: Given null content between pieces, When read, Then both pieces arrive', async () => {
  const text =
    chunk({ content: 'first' }) +
    chunk({ content: null }) +
    chunk({ content: 'last' }) +
    done
  const answer = stream(encoder.encode(text))
  await expect(collect(ask(answer))).resolves.toEqual(['first', 'last'])
})

test('F50-AC195: Given a line without a colon, When read, Then the iterator fails', async () => {
  const answer = stream(encoder.encode(body + 'private text\n' + done))
  await expect(collect(ask(answer))).rejects.toThrow(failure)
})

test('F50-AC195: Given data after DONE, When read, Then the trailing data is ignored', async () => {
  const answer = stream(encoder.encode(sample + 'data: invalid\n\n'))
  await expect(collect(ask(answer))).resolves.toEqual(pieces)
})

test('F50-AC195: Given no DONE, When the stream closes, Then the last piece is kept', async () => {
  const answer = stream(encoder.encode(body.trimEnd()))
  await expect(collect(ask(answer))).resolves.toEqual(pieces)
})

test.each([{}, null])(
  'F50-AC18: Given a non-stream answer %j, When read, Then the iterator fails',
  async (answer) => {
    await expect(collect(ask(answer))).rejects.toThrow(failure)
  },
)

test.each([
  ['invalid JSON', 'data: private text\n\n'],
  ['an empty stream', ''],
  ['only metadata', metadata + done],
  ['an unknown answer', body + event({ response: 'private text' })],
  ['a malformed delta', body + chunk({ content: 42 })],
  ['a missing delta', body + event({ choices: [{}], usage })],
])(
  'F50-AC18: Given %s, When read, Then the iterator fails without exposing the answer',
  async (_, text) => {
    const answer = stream(encoder.encode(text))
    await expect(collect(ask(answer))).rejects.toThrow(failure)
  },
)

test('F50-AC195: Given an unknown delta field, When read, Then content still arrives', async () => {
  const text = chunk({ content: 'first', tool_calls: null }) + done
  await expect(collect(ask(stream(encoder.encode(text))))).resolves.toEqual([
    'first',
  ])
})

test('F50-AC195: Given numeric content, When read, Then the iterator fails', async () => {
  const text = chunk({ content: 42 }) + body + done
  await expect(collect(ask(stream(encoder.encode(text))))).rejects.toThrow(
    failure,
  )
})

test('F50-AC18: Given a binding exception, When read, Then the iterator fails without exposing the message', async () => {
  const run = vi.fn().mockRejectedValue(new Error(messages[0].content))
  const answer = askWorkersAiStream({ run }, direct)(messages)
  await expect(collect(answer)).rejects.toThrow(failure)
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC18: Given a stream error after one piece, When read, Then the first piece arrives before the failure', async () => {
  const answer = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(chunk({ content: 'first' })))
    },
    pull(controller) {
      controller.error(new Error('private text'))
    },
  })
  const iterator = ask(answer)[Symbol.asyncIterator]()
  await expect(iterator.next()).resolves.toEqual({
    value: 'first',
    done: false,
  })
  await expect(iterator.next()).rejects.toThrow(failure)
})

const input = { messages, ...TRANSLATION_CALL_OPTIONS, stream: true }

test('F50-AC27: Given a gateway, When streaming, Then the call skips caching and logging', async () => {
  const run = vi.fn().mockResolvedValue(stream(bytes))
  await collect(askWorkersAiStream({ run }, parseGateway('slide'))(messages))
  expect(run.mock.calls).toEqual([
    [
      TRANSLATION_MODEL,
      input,
      { gateway: { id: 'slide', skipCache: true, collectLog: false } },
    ],
  ])
})

test('F50-AC27: Given no gateway, When streaming, Then the model receives the streaming input without options', async () => {
  const run = vi.fn().mockResolvedValue(stream(bytes))
  await collect(askWorkersAiStream({ run }, direct)(messages))
  expect(run.mock.calls).toEqual([[TRANSLATION_MODEL, input]])
})

test('F50-AC27: Given an invalid gateway, When streaming, Then the iterator fails without calling the binding', async () => {
  const run = vi.fn()
  const answer = askWorkersAiStream({ run }, parseGateway(''))(messages)
  await expect(collect(answer)).rejects.toThrow(failure)
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC195: Given an open stream, When the consumer breaks after one piece, Then upstream is cancelled', async () => {
  const cancel = vi.fn()
  const answer = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(body))
    },
    cancel,
  })
  for await (const piece of ask(answer)) {
    expect(piece).toBe(pieces[0])
    break
  }
  expect(cancel).toHaveBeenCalledTimes(1)
})
