import { expect, it } from 'vitest'
import { isDraft } from '../document'
import { externalTransmission } from './external-transmission'

it('F50-AC318: Given the external transmission notice, When the Cloudflare purpose is read, Then it includes slide titles, descriptions and published articles, and the names of events and communities with what these say of themselves', () => {
  const purpose = externalTransmission.rows.find((row) =>
    row.destination.startsWith('Cloudflare'),
  )?.purpose
  expect(purpose).toContain(
    '公開スライドの各ページの文字、題名、説明、公開した記事の本文、イベントの題名、コミュニティの名前と紹介文を読者の言語に自動で翻訳するため',
  )
})

it('F50-AC318: Given the expanded translation scope, When the published notice is read, Then its history ends with the dated translation revision, after the one before it as that was published', () => {
  expect(isDraft(externalTransmission)).toBe(false)
  expect(externalTransmission.history.slice(-2)).toEqual([
    {
      date: '2026年12月15日',
      summary:
        '自動翻訳のために送る情報に、公開スライドの題名、説明、公開した記事の本文を追記',
    },
    {
      date: '2026年12月31日',
      summary:
        '自動翻訳のために送る情報に、イベントの題名、コミュニティの名前と紹介文を追記',
    },
  ])
  for (const entry of externalTransmission.history) {
    expect(entry.date.trim()).not.toBe('')
  }
})
