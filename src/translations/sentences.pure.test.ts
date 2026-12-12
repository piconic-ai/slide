import { expect, it } from 'vitest'
import { normalizeSentence, normalizeSentences } from './sentences'

it('Given a sentence with line breaks, tabs and an ideographic space, When normalized, Then every run of white space is one space and the ends are trimmed', () => {
  expect(normalizeSentence('  Hello\n\t world　again  ')).toBe(
    'Hello world again',
  )
})

it('Given the same character composed and decomposed, When normalized, Then both give the same text', () => {
  expect(normalizeSentence('が')).toBe('が')
  expect(normalizeSentence('か\u3099')).toBe('が')
})

it('Given a full-width letter, When normalized, Then it stays full-width', () => {
  expect(normalizeSentence('ＡＢＣ')).toBe('ＡＢＣ')
})

it('Given sentences, When the list is normalized, Then their count and order are kept', () => {
  expect(normalizeSentences([' B ', 'A', ' B'])).toEqual(['B', 'A', 'B'])
})

it('Given two lists that differ only in white space, When normalized, Then they are equal', () => {
  const expected = ['Hello world', 'また 明日']
  expect(normalizeSentences([' Hello\tworld', ' また　明日 '])).toEqual(
    expected,
  )
  expect(normalizeSentences(['Hello world', 'また 明日'])).toEqual(expected)
})

it('Given a list with a sentence of white space only, When normalized, Then the list is refused', () => {
  expect(normalizeSentences(['Hello', ' \t　', 'again'])).toBeNull()
})

it('Given an empty list, When normalized, Then the list is refused', () => {
  expect(normalizeSentences([])).toBeNull()
})
