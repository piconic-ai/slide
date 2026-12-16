import { expect, test } from 'vitest'
import {
  EMPTY_LINES,
  MAX_LINE_CHARS,
  lastLine,
  nextLines,
  readPageLine,
  unsettledPages,
  type LineBuffer,
} from './stream-lines'

const asked = new Map([
  [3, 2],
  [5, 1],
  [1, 1],
])
const none = new Set<number>()
const answer = { page: 3, source: 'ja', texts: ['Overview', 'Results'] }
const first = JSON.stringify(answer)
const second = '{"page":5,"source":"ja","texts":["😀"]}'
const both = first + '\r\n' + second + '\n'

test.each([
  { given: 'one fragment', parts: [both] },
  { given: 'single code units', parts: both.split('') },
  { given: 'a split object', parts: [both.slice(0, 7), both.slice(7)] },
  { given: 'a split CRLF', parts: [first + '\r', '', '\n' + second + '\n'] },
])(
  'F50-AC195: Given $given, When collecting lines, Then both arrive in order',
  ({ parts }) => {
    let state: LineBuffer = EMPTY_LINES
    const lines: string[] = []
    for (const part of parts) {
      const result = nextLines(state, part)
      state = result.state
      lines.push(...result.lines)
    }
    expect(lines).toEqual([first, second])
    expect(lastLine(state)).toBeNull()
  },
)

test('F50-AC197: Given blank lines and an unterminated line, When collecting, Then only normal completion yields the last line', () => {
  const result = nextLines(EMPTY_LINES, '\n \t\r\n' + first + '\n' + second)
  expect(result.lines).toEqual([first])
  expect(lastLine(result.state)).toBe(second)
  expect(lastLine(nextLines(EMPTY_LINES, '  \t').state)).toBeNull()
})

const full = '😀'.repeat(16_384)

test('F50-AC197: Given a line at the limit, When terminated by LF or CRLF, Then the full line is returned once', () => {
  expect(nextLines(EMPTY_LINES, full + '\n').lines).toEqual([full])
  expect(nextLines(EMPTY_LINES, full + '\r\n').lines).toEqual([full])
})

test('F50-AC197: Given a line at the limit, When CR and LF arrive separately, Then only LF completes the line', () => {
  const pending = nextLines(EMPTY_LINES, full + '\r')
  expect(pending.lines).toEqual([])
  expect(lastLine(pending.state)).toBeNull()
  expect(nextLines(pending.state, '\n').lines).toEqual([full])
})

test('F50-AC197: Given a line one unit over the limit, When terminated by CRLF, Then only the next line is returned', () => {
  const text = full + 'x\r\n' + first + '\r\n'
  expect(nextLines(EMPTY_LINES, text).lines).toEqual([first])
})

test('F50-AC197: Given a line at the limit and one unit over, When both end, Then only the first and following good line survive', () => {
  expect(MAX_LINE_CHARS).toBe(32_768)
  const text = full + '\n' + full + 'x\n' + first + '\n'
  expect(nextLines(EMPTY_LINES, text).lines).toEqual([full, first])
})

test('F50-AC197: Given a fragmented oversized line, When a valid suffix arrives, Then it is skipped until the next newline', () => {
  const start = nextLines(EMPTY_LINES, full)
  const overflow = nextLines(start.state, 'x')
  expect(overflow).toEqual({ state: { kind: 'skipping' }, lines: [] })
  expect(lastLine(overflow.state)).toBeNull()
  expect(nextLines(overflow.state, first + '\n' + second + '\n').lines).toEqual(
    [second],
  )
  expect(nextLines(start.state, '\n').lines).toEqual([full])
})

test('F50-AC195: Given reversed page numbers, When read, Then each translation is available in arrival order', () => {
  const { lines } = nextLines(EMPTY_LINES, second + '\n' + first + '\n')
  expect(lines.map((line) => readPageLine(line, asked, none, 'en'))).toEqual([
    { kind: 'translated', page: 5, source: 'ja', texts: ['😀'] },
    { kind: 'translated', ...answer },
  ])
})

test('F50-AC197: Given English input with escaped content, When read for Japanese, Then the exact strings survive', () => {
  const texts = ['  概要\n"結果" } <b>  ', '引用']
  const data = { page: 3, source: 'en', texts }
  const line = ' \t' + JSON.stringify({ ...data, extra: true }) + '  '
  const { lines } = nextLines(EMPTY_LINES, line + '\n')
  expect(lines).toEqual([line])
  expect(readPageLine(line, asked, none, 'ja')).toEqual({
    kind: 'translated',
    ...data,
  })
})

test.each(['en', 'other'])(
  'F50-AC197: Given source %s and no texts, When read for English, Then the page is untranslatable',
  (source) => {
    const line = JSON.stringify({ page: 3, source, texts: [] })
    expect(readPageLine(line, asked, none, 'en')).toEqual({
      kind: 'untranslatable',
      page: 3,
      source,
    })
  },
)

test.each([
  ['an explanation', 'Answer: ' + first],
  ['a trailing explanation', first + ' done'],
  ['a code fence', '```json\n' + first + '\n```'],
  ['an outer array', '[' + first + ']'],
  ['two objects', first + second],
  ['a truncated object', '{"page":3,"source":"ja","texts":["Over'],
  ['a primitive', 'null'],
  ['an empty line', ''],
])(
  'F50-AC197: Given %s, When read, Then the line is ignored as not-json',
  (_, line) => {
    expect(readPageLine(line, asked, none, 'en')).toEqual({
      kind: 'ignored',
      reason: 'not-json',
    })
  },
)

test.each<[string, string, Record<string, unknown>]>([
  ['a string number', 'wrong-shape', { page: '3' }],
  ['a fractional number', 'wrong-shape', { page: 3.5 }],
  ['bad source before lookup', 'wrong-shape', { page: 9, source: 'fr' }],
  ['a non-array', 'wrong-shape', { texts: 'a' }],
  ['a numeric text', 'wrong-shape', { texts: [1] }],
  ['an unrequested page', 'unknown-page', { page: 7 }],
  ['an unknown settled number', 'unknown-page', { page: 9 }],
  ['a valid repeated answer', 'duplicate', { page: 5, texts: ['a'] }],
  ['a settled page with extra texts', 'duplicate', { page: 5 }],
  ['same-language translations', 'wrong-shape', { source: 'en' }],
  ['translations for other', 'wrong-shape', { source: 'other' }],
  ['too many texts', 'wrong-count', { texts: ['a', 'b', 'c'] }],
  ['too few texts', 'wrong-count', { texts: ['a'] }],
  ['no translations', 'wrong-count', { texts: [] }],
  ['one blank instead of two texts', 'wrong-count', { texts: [' '] }],
  ['a blank translation', 'wrong-shape', { texts: ['a', ' \t'] }],
  ['an empty translation', 'wrong-shape', { texts: ['', 'b'] }],
])(
  'F50-AC197: Given %s, When read, Then the line is ignored as %s',
  (_, reason, fields) => {
    const line = JSON.stringify({ ...answer, ...fields })
    expect(readPageLine(line, asked, new Set([5, 9]), 'en')).toEqual({
      kind: 'ignored',
      reason,
    })
  },
)

test.each([
  { given: 'all', settled: [1, 3, 5], pending: [] },
  { given: 'some', settled: [5], pending: [3, 1] },
  { given: 'no', settled: [], pending: [3, 5, 1] },
])(
  'F50-AC197: Given $given pages settled, When finishing, Then unsettled numbers retain request order',
  ({ settled, pending }) => {
    expect(unsettledPages(asked, new Set(settled))).toEqual(pending)
  },
)
