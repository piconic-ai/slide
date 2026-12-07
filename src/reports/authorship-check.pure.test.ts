import { describe, expect, it } from 'vitest'
import {
  claimStateOf,
  codeInDescriptions,
  nextCheckAt,
} from './authorship-check'

const code = 'slide-0f8fad5b-d9cb-469f-a165-70867728950e'

describe('codeInDescriptions', () => {
  it.each([
    ['the code alone', [code]],
    ['the code at the end of a description', ['YAPC の発表です。 ' + code]],
    ['the code touching Japanese text', ['確認コード' + code + 'です']],
    ['the code in brackets', [`(${code})`]],
    ['the code across a line break', ['About the talk\n' + code + '\n']],
    ['the code in capitals', [code.toUpperCase()]],
    [
      'the code in full width',
      [
        code.replace(/[a-z0-9-]/g, (c) =>
          String.fromCodePoint(c.codePointAt(0)! + 0xfee0),
        ),
      ],
    ],
    ['the code in the second of several descriptions', ['', 'Other', code]],
  ])(
    'F47-AC53, F47-AC54: Given %s, When the descriptions are checked, Then the code is found',
    (_, descriptions) => {
      expect(codeInDescriptions(descriptions, code)).toBe(true)
    },
  )

  it.each([
    ['no description', []],
    ['empty descriptions', ['', '   ']],
    ['a description without the code', ['About the talk']],
    [
      'the code of another claimant',
      ['slide-6ba7b810-9dad-11d1-80b4-00c04fd430c8'],
    ],
    ['the code cut short', [code.slice(0, -1)]],
    ['the code inside a longer code', [code + 'f', 'x' + code, code + '-2']],
    ['the code broken by a space', [code.replace('-', ' - ')]],
  ])(
    'F47-AC53, F47-AC55: Given %s, When the descriptions are checked, Then the code is not found',
    (_, descriptions) => {
      expect(codeInDescriptions(descriptions, code)).toBe(false)
    },
  )

  it('F47-AC55: Given a blank code, When any description is checked, Then nothing matches', () => {
    expect(codeInDescriptions(['', ' ', 'text'], '')).toBe(false)
    expect(codeInDescriptions(['', ' ', 'text'], '  ')).toBe(false)
  })

  it('Given a code padded with spaces, When the description holds it, Then it is found', () => {
    expect(codeInDescriptions([code], `  ${code}\n`)).toBe(true)
  })

  it('Given an earlier occurrence inside a longer word, When a later one stands alone, Then the code is found', () => {
    expect(codeInDescriptions([`${code}x ${code}`], code)).toBe(true)
  })
})

describe('nextCheckAt', () => {
  it.each([
    [null, 100, 100],
    [100, 100, 160],
    [100, 159, 160],
    [100, 160, 160],
    [100, 500, 500],
  ])(
    'F47-AC56: Given the last read at %s, When asked at %s, Then the next read is allowed at %s',
    (last, now, expected) => {
      expect(nextCheckAt(last, now)).toBe(expected)
    },
  )
})

describe('claimStateOf', () => {
  const row = {
    code: code,
    status: 'pending' as const,
    issuedAt: 5,
    requestedAt: null,
  }
  it.each([
    [{ ...row, code: null, status: null, issuedAt: null }, { kind: 'open' }],
    [row, { kind: 'issued', code, issuedAt: 5 }],
    [
      { ...row, requestedAt: 9 },
      { kind: 'requested', code, issuedAt: 5 },
    ],
    [{ ...row, status: 'rejected' as const }, { kind: 'rejected' }],
    [
      { ...row, status: 'rejected' as const, requestedAt: 9 },
      { kind: 'rejected' },
    ],
    [{ ...row, status: 'accepted' as const }, { kind: 'open' }],
    [{ ...row, issuedAt: null }, { kind: 'open' }],
  ])(
    'F47-AC51, F47-AC52, F47-AC55: Given the stored dispute %j, When its state is read, Then it is %j',
    (stored, expected) => {
      expect(claimStateOf(stored)).toEqual(expected)
    },
  )
})
