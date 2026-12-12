import { expect, it } from 'vitest'
import { worthAsking } from './source-language'

it('F50-AC5: Given a Japanese page and a Japanese reader, When asked whether to translate, Then it is not worth asking', () => {
  expect(worthAsking(['Introduction', 'はじめに'], 'ja')).toBe(false)
})

it('F50-AC5: Given an English page and an English reader, When asked, Then it is not worth asking', () => {
  expect(worthAsking(['Introduction'], 'en')).toBe(false)
})

it('Given a Japanese page and an English reader, When asked, Then it is worth asking', () => {
  expect(worthAsking(['Introduction', 'はじめに'], 'en')).toBe(true)
})

it('Given an English page and a Japanese reader, When asked, Then it is worth asking', () => {
  expect(worthAsking(['2026', 'Getting started!'], 'ja')).toBe(true)
})

it('Given a page of kanji only and an English reader, When asked, Then it is worth asking', () => {
  expect(worthAsking(['目次', '概要'], 'en')).toBe(true)
})

it('Given a page of katakana only, When asked, Then it is worth asking for an English reader and not for a Japanese one', () => {
  for (const word of ['スライド', 'ｽﾗｲﾄﾞ']) {
    expect(worthAsking([word], 'en')).toBe(true)
    expect(worthAsking([word], 'ja')).toBe(false)
  }
})

it('F50-AC6: Given a Korean page, When asked, Then it is not worth asking for either reader', () => {
  const page = ['AI', '소개']
  expect(worthAsking(page, 'en')).toBe(false)
  expect(worthAsking(page, 'ja')).toBe(false)
})

it('F50-AC6: Given a Russian page and a Japanese reader, When asked, Then it is not worth asking', () => {
  expect(worthAsking(['Введение'], 'ja')).toBe(false)
})

it('F50-AC6: Given a page that mixes Latin and Cyrillic words and a Japanese reader, When asked, Then it is not worth asking', () => {
  expect(worthAsking(['API', 'Введение'], 'ja')).toBe(false)
})

it('Given an English page with letters of the common script and a Japanese reader, When asked, Then it is worth asking', () => {
  expect(worthAsking(['Latency 10 µs', '5 ℓ of water'], 'ja')).toBe(true)
})

// Even a single Japanese quote can exclude an otherwise English page.
it('Given an English page that quotes one Japanese word and a Japanese reader, When asked, Then it is not worth asking', () => {
  expect(worthAsking(['Kaizen (改善) in practice'], 'ja')).toBe(false)
})

it('Given numbers, symbols and emoji only, When asked, Then it is not worth asking for either reader', () => {
  const page = ['2026', '→ 100%', '🎉']
  expect(worthAsking(page, 'en')).toBe(false)
  expect(worthAsking(page, 'ja')).toBe(false)
})

// The model decides whether a page written in Latin script is English.
it('Given a French page and a Japanese reader, When asked, Then it is worth asking', () => {
  expect(worthAsking(['Résumé de la conférence'], 'ja')).toBe(true)
})

it('Given an empty list, When asked, Then it is not worth asking for either reader', () => {
  expect(worthAsking([], 'en')).toBe(false)
  expect(worthAsking([], 'ja')).toBe(false)
})
