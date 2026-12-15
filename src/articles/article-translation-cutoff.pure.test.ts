import { expect, test } from 'vitest'
import { articleTranslation } from './article-translation'
import { articleTranslationBatches } from './article-translation-batches'

const caps = { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 }

test('F50-AC110: Given more paragraphs than one request can hold, When parsing the article, Then batches include the last paragraph in order', () => {
  const html = '<p>星</p>'.repeat(200) + '<p>末尾</p>'
  const pieces = articleTranslation({ status: 'published', html }, 'en', caps)
  const texts = pieces?.map(({ text }) => text) ?? []
  const batches = articleTranslationBatches(texts, caps)
  expect(batches.map((batch) => batch.length)).toEqual([40, 40, 40, 40, 40, 1])
  expect(texts).toEqual([...Array(200).fill('星'), '末尾'])
})

test('F50-AC110: Given a single node longer than the request caps, When parsing the article, Then its pieces cover the whole node and the following paragraph remains', () => {
  const full = '星'.repeat(1000)
  const html = '<p>' + full.repeat(10) + '月</p><p>末尾</p>'
  const pieces = articleTranslation({ status: 'published', html }, 'en', caps)
  const expected = [...Array(10).fill(full), '月', '末尾']
  expect(pieces?.map(({ text }) => text)).toEqual(expected)
  expect(pieces?.map(({ start, end }) => html.slice(start, end))).toEqual(
    expected,
  )
})
