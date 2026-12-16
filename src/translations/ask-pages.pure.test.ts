import { expect, test, vi } from 'vitest'
import { askPages } from './ask-pages'
import { translationMessages, type ChatMessage } from './prompt'

const pages = [
  { page: 3, sentences: ['三'] },
  { page: 4, sentences: ['四', '番目'] },
  { page: 5, sentences: ['五'] },
]
const three = '{"page":3,"source":"ja","texts":["Three"]}\n'
const four = '{"page":4,"source":"ja","texts":["Four","th"]}\n'
const five = '{"page":5,"source":"ja","texts":["Five"]}\n'
const first = { kind: 'translated', page: 5, source: 'ja', texts: ['Five'] }
const second = { kind: 'translated', page: 3, source: 'ja', texts: ['Three'] }
const third = {
  kind: 'translated',
  page: 4,
  source: 'ja',
  texts: ['Four', 'th'],
}
const failed = pages.map(({ page }) => ({ kind: 'failed', page }))

async function* pieces(...parts: string[]) {
  yield* parts
}

function collect(...parts: string[]) {
  return Array.fromAsync(askPages(() => pieces(...parts), pages, 'en'))
}

test('F50-AC195: Given three pages, When answers arrive out of order, Then one call preserves input order and results follow arrival order', async () => {
  const ask = vi.fn((_messages: readonly ChatMessage[]) =>
    pieces(five, three, four),
  )
  expect(await Array.fromAsync(askPages(ask, pages, 'en'))).toStrictEqual([
    first,
    second,
    third,
  ])
  expect(ask).toHaveBeenCalledTimes(1)
  const user = ask.mock.calls[0][0][1]
  expect(user.role).toBe('user')
  expect(JSON.parse(user.content)).toStrictEqual({
    target: 'en',
    pages: [
      { page: 3, texts: ['三'] },
      { page: 4, texts: ['四', '番目'] },
      { page: 5, texts: ['五'] },
    ],
  })
})

test('F50-AC195: Given a pause after one line, When reading before release, Then only the first result is available', async () => {
  const waiting = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  async function* ask() {
    yield five
    waiting.resolve()
    await gate.promise
    yield three + four
  }
  const reader = askPages(ask, pages, 'en')[Symbol.asyncIterator]()
  expect(await reader.next()).toEqual({ done: false, value: first })
  const next = reader.next()
  await waiting.promise
  expect(await Promise.race([next, 'pending'])).toBe('pending')
  gate.resolve()
  expect(await next).toEqual({ done: false, value: second })
  expect(await reader.next()).toEqual({ done: false, value: third })
  expect((await reader.next()).done).toBe(true)
})

test('F50-AC195: Given single characters, When the last line lacks LF, Then all pages arrive in order', async () => {
  expect(await collect(...(five + three + four).trimEnd())).toStrictEqual([
    first,
    second,
    third,
  ])
})

test('F50-AC197: Given three pages, When each line ends with one backslash before LF, Then all three are translated', async () => {
  const lines = [five, three, four].map((line) => line.trimEnd() + '\\\n')
  expect(await collect(...lines)).toStrictEqual([first, second, third])
})

test('F50-AC197: Given a final backslash without LF, When the stream ends cleanly, Then the last page is translated', async () => {
  expect(await collect(five, three, four.trimEnd() + '\\')).toStrictEqual([
    first,
    second,
    third,
  ])
})

test('F50-AC197: Given escaped text, When a line ends with one backslash, Then the path and newline are preserved', async () => {
  const line = '{"page":5,"source":"ja","texts":["C:\\\\temp\\nFive"]}\\\n'
  expect(await collect(line, three, four)).toStrictEqual([
    { ...first, texts: ['C:\\temp\nFive'] },
    second,
    third,
  ])
})

test.each([
  ['invalid JSON', 'not JSON'],
  ['two trailing backslashes', four.trimEnd() + '\\\\'],
  ['a backslash after an incomplete object', four.slice(0, -2) + '\\'],
  ['too few translations', '{"page":4,"source":"ja","texts":["Fourth"]}'],
  ['too many translations', '{"page":4,"source":"ja","texts":["a","b","c"]}'],
  ['an empty translation', '{"page":4,"source":"ja","texts":["Four",""]}'],
  ['a translated exclusion', '{"page":4,"source":"other","texts":["a","b"]}'],
])(
  'F50-AC197: Given %s, When the answer ends, Then only the missing page fails last',
  async (_, bad) => {
    expect(await collect(five, bad + '\n', three)).toStrictEqual([
      first,
      second,
      failed[1],
    ])
  },
)

test('F50-AC197: Given mixed languages, When pages arrive, Then target and other languages are excluded separately', async () => {
  expect(
    await collect(
      five,
      '{"page":3,"source":"en","texts":[]}\n',
      '{"page":4,"source":"other","texts":[]}\n',
    ),
  ).toStrictEqual([
    first,
    { kind: 'untranslatable', page: 3, source: 'en' },
    { kind: 'untranslatable', page: 4, source: 'other' },
  ])
})

test('F50-AC197: Given unknown and duplicate numbers, When reading, Then the first valid answer for each requested page wins', async () => {
  expect(
    await collect(
      '{"page":6,"source":"ja","texts":["Six"]}\n',
      five,
      '{"page":5,"source":"en","texts":[]}\n',
      '{"page":3,"source":"ja","texts":[]}\n',
      three,
      four,
    ),
  ).toStrictEqual([first, second, third])
})

test('F50-AC197: Given prose and fences, When reading, Then valid lines still arrive', async () => {
  const fence = '```\n'
  expect(await collect('Answer:\n', fence, five, fence, three, four)).toEqual([
    first,
    second,
    third,
  ])
})

test('F50-AC197: Given an empty answer, When it ends, Then every page fails', async () => {
  expect(await collect()).toStrictEqual(failed)
})

test('F50-AC197: Given an immediate exception, When asking, Then every page fails without details', async () => {
  const ask = vi.fn(() => {
    throw new Error('private')
  })
  expect(await Array.fromAsync(askPages(ask, pages, 'en'))).toStrictEqual(
    failed,
  )
  expect(ask).toHaveBeenCalledTimes(1)
})

test('F50-AC197: Given one complete line, When the stream breaks before the next LF, Then only the complete result survives', async () => {
  async function* ask() {
    yield five + three.trimEnd()
    throw new Error('private')
  }
  expect(await Array.fromAsync(askPages(ask, pages, 'en'))).toStrictEqual([
    first,
    failed[0],
    failed[1],
  ])
})

function openStream(body: string) {
  const closed = vi.fn()
  const extra = vi.fn()
  const gate = Promise.withResolvers<void>()
  async function* ask() {
    try {
      yield body
      extra()
      await gate.promise
      yield 'extra'
    } finally {
      closed()
    }
  }
  return { ask, closed, extra }
}

test('F50-AC195: Given all pages settled, When upstream stays open, Then reading stops before another piece', async () => {
  const { ask, closed, extra } = openStream(five + three + four)
  expect(await Array.fromAsync(askPages(ask, pages, 'en'))).toStrictEqual([
    first,
    second,
    third,
  ])
  expect(extra).not.toHaveBeenCalled()
  expect(closed).toHaveBeenCalledTimes(1)
})

test('F50-AC195: Given a consumer break, When the first result arrives, Then upstream closes', async () => {
  const { ask, closed, extra } = openStream(five)
  for await (const result of askPages(ask, pages, 'en')) {
    expect(result).toStrictEqual(first)
    break
  }
  expect(extra).not.toHaveBeenCalled()
  expect(closed).toHaveBeenCalledTimes(1)
})

test('F50-AC195: Given one page, When asking, Then the same instruction carries a single page', async () => {
  const one = [{ page: 7, sentences: ['Hello'] }]
  const ask = vi.fn(() =>
    pieces('{"page":7,"source":"en","texts":["こんにちは"]}'),
  )
  expect(await Array.fromAsync(askPages(ask, one, 'ja'))).toStrictEqual([
    { kind: 'translated', page: 7, source: 'en', texts: ['こんにちは'] },
  ])
  expect(ask.mock.calls).toEqual([[translationMessages(one, 'ja')]])
})
