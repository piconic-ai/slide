import { expect, it } from 'vitest'
import {
  ORIGINAL_MESSAGE,
  TEXT_MESSAGE,
  TEXT_REQUEST,
  TRANSLATED_MESSAGE,
  TRANSLATION_MESSAGE,
  TRANSLATION_SOURCE,
} from './translation'

const { translationId, translatable, withEdges, fittingTexts } = new Function(
  TRANSLATION_SOURCE +
    '; return { translationId, translatable, SKIPPED, withEdges, fittingTexts }',
)() as {
  translationId: (value: unknown) => string | null
  translatable: (text: string) => boolean
  SKIPPED: string
  withEdges: (original: string, translated: string) => string
  fittingTexts: (texts: unknown, count: number) => string[] | null
}

it('F50-AC40: Given a label value, When checked, Then only trimmed text of one to 64 characters is kept', () => {
  const labelText = new Function(
    TRANSLATION_SOURCE + '; return labelText',
  )() as (value: unknown) => string | null
  for (const text of [
    ' Automatic translation ',
    '英語から自動翻訳',
    'x'.repeat(64),
  ]) {
    expect(labelText(text)).toBe(text.trim())
  }
  for (const value of ['', '  ', 'x'.repeat(65), 1, null, undefined, [], {}]) {
    expect(labelText(value)).toBeNull()
  }
})

it('Given an id of letters, digits and hyphens, When checked, Then it is kept, and anything else is refused', () => {
  for (const id of [
    'a',
    'Z'.repeat(64),
    '550e8400-e29b-41d4-a716-446655440000',
  ]) {
    expect(translationId(id)).toBe(id)
  }
  for (const value of ['', 'a'.repeat(65), 'a b', '<a', 'あ', 42, null]) {
    expect(translationId(value)).toBeNull()
  }
})

it('Given text with a letter of any script, When asked, Then it is translatable', () => {
  for (const text of ['Hello', 'こんにちは', ' 1. はじめに ']) {
    expect(translatable(text)).toBe(true)
  }
})

it('Given white space, digits and symbols only, When asked, Then it is not translatable', () => {
  for (const text of ['', '  \n', '2026', '→ 100%']) {
    expect(translatable(text)).toBe(false)
  }
})

it('Given an original with white space at both ends, When the translation is put in, Then the ends stay and only the middle changes', () => {
  expect(withEdges('  こんにちは\n', ' Hello ')).toBe('  Hello\n')
})

it('Given an original with no white space at the ends, When the translation is put in, Then none is added', () => {
  expect(withEdges('こんにちは', ' Hello ')).toBe('Hello')
})

it('F50-AC24: Given a translation that holds tags, When it is put in, Then it is the same characters, not changed or escaped', () => {
  expect(withEdges('a', '<b>x</b> &amp;')).toBe('<b>x</b> &amp;')
})

it('Given texts of the expected count, When checked, Then they fit', () => {
  const texts = ['Hello', '']
  expect(fittingTexts(texts, 2)).toBe(texts)
  expect(fittingTexts([], 0)).toEqual([])
})

it('Given texts of another count, or with something that is not a string, or no list at all, When checked, Then they are refused', () => {
  for (const value of [[], ['a', 'b'], [1], Array<string>(1), 'a', null]) {
    expect(fittingTexts(value, 1)).toBeNull()
  }
})

it('Given the message names, Then they are five different names that start with slide:', () => {
  expect([
    TEXT_REQUEST,
    TEXT_MESSAGE,
    TRANSLATION_MESSAGE,
    TRANSLATED_MESSAGE,
    ORIGINAL_MESSAGE,
  ]).toEqual([
    'slide:text-request',
    'slide:text',
    'slide:translation',
    'slide:translated',
    'slide:original',
  ])
})

it('F50-AC65 F50-AC66: Given a peitho mount record, When matching a page, Then only its zero-based index and matching nonblank key identify the section', () => {
  const matches = new Function(
    TRANSLATION_SOURCE + '; return matchesPeithoPage',
  )() as (
    page: unknown,
    index: unknown,
    key: unknown,
    slideKey: unknown,
  ) => boolean
  expect(matches(1, 0, 'alpha', 'alpha')).toBe(true)
  expect(matches(3, 2, 'charlie', 'charlie')).toBe(true)
  for (const page of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(matches(page, page - 1, 'a', 'a')).toBe(false)
  }
  expect(matches('3', 2, 'a', 'a')).toBe(false)
  for (const index of [-1, 0, 1.5, 3, '2', null]) {
    expect(matches(3, index, 'a', 'a')).toBe(false)
  }
  for (const key of ['', '  ', null, undefined, 1]) {
    expect(matches(3, 2, key, key)).toBe(false)
  }
  expect(matches(3, 2, 'charlie', 'delta')).toBe(false)
})
