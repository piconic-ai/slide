import { expect, it } from 'vitest'
import { isDraft } from '../document'
import { externalTransmission } from './external-transmission'

it('F50-AC122: Given the external transmission notice, When the Cloudflare purpose is read, Then it includes slide titles, descriptions and published articles', () => {
  const purpose = externalTransmission.rows.find((row) =>
    row.destination.startsWith('Cloudflare'),
  )?.purpose
  expect(purpose).toContain(
    '公開スライドの各ページの文字、題名、説明、公開した記事の本文',
  )
})

it('F50-AC122: Given the expanded translation scope, When the published notice is read, Then its history ends with the dated translation revision', () => {
  expect(isDraft(externalTransmission)).toBe(false)
  expect(externalTransmission.history.at(-1)).toEqual({
    date: '2026年12月15日',
    summary:
      '自動翻訳のために送る情報に、公開スライドの題名、説明、公開した記事の本文を追記',
  })
  for (const entry of externalTransmission.history) {
    expect(entry.date.trim()).not.toBe('')
  }
})
