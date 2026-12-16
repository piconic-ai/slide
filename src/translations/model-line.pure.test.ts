import { expect, test } from 'vitest'
import { readModelLine } from './model-line'

const asked = new Map([[3, 1]])
const settled = new Set<number>()
const answer = { page: 3, source: 'ja', texts: ['C:\\docs\nOverview'] }
const line = JSON.stringify(answer)

test.each([
  ['no suffix', line],
  ['one trailing backslash', line + '\\'],
])(
  'F50-AC197: Given a JSON object with %s, When read, Then the translation preserves the backslash and newline in the text',
  (_, input) => {
    expect(readModelLine(input, asked, settled, 'en')).toStrictEqual({
      kind: 'translated',
      ...answer,
    })
  },
)

test.each([
  ['two trailing backslashes', line + '\\\\'],
  ['a space before the backslash', line + ' \\'],
  ['a space after the backslash', line + '\\ '],
  ['an unfinished string', '{"page":3,"source":"ja","texts":["Overview\\"'],
  ['a backslash after a bracket', line.slice(0, -1) + '\\'],
  ['an empty line', ''],
])('F50-AC197: Given %s, When read, Then the line is ignored', (_, input) => {
  expect(readModelLine(input, asked, settled, 'en').kind).toBe('ignored')
})

test('F50-AC197: Given a settled page, When its answer ends with one backslash, Then the duplicate is ignored', () => {
  expect(readModelLine(line + '\\', asked, new Set([3]), 'en')).toStrictEqual({
    kind: 'ignored',
    reason: 'duplicate',
  })
})
