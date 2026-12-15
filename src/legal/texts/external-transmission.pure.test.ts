import { expect, it } from 'vitest'
import { externalTransmission } from './external-transmission'

it('F50-AC25: Given the page of external transmission, When the row of Cloudflare is read, Then its purpose says the text of slides is sent to an AI to be translated, and that what is sent is not used to train an AI', () => {
  const rows = externalTransmission.rows.filter((row) =>
    row.destination.startsWith('Cloudflare'),
  )
  expect(rows).toHaveLength(1)
  for (const word of ['翻訳', 'AI', '学習']) {
    expect(rows[0]?.purpose).toContain(word)
  }
})

it('Given the revision history, When read, Then the published line about translation is kept as it was published', () => {
  expect(externalTransmission.history).toContainEqual({
    date: '2026年12月12日',
    summary: '自動翻訳のための送信について追記',
  })
})

it('F34-AC3: Given the revision history, When read, Then it retains the published entry about external slides', () => {
  expect(externalTransmission.history).toContainEqual({
    date: '2026年12月15日',
    summary:
      '外部スライドを表示するときの送信の説明を、画面を挙げない書き方に改め、リファラーと付箋についての記述を削除',
  })
})

it('Given the page, When read, Then the lead sentence does not carry the external-slide explanation, which sits in the note below the table', () => {
  expect(externalTransmission.description).not.toContain(
    '外部サイトに直接接続し',
  )
  expect(externalTransmission.note).toContain('外部サイトに直接接続し')
})

it('Given the note, When read, Then it explains external slides without naming a screen, a cover, the referrer or sticky notes', () => {
  const description = externalTransmission.note
  expect(description).toContain('外部サイトに直接接続し')
  for (const word of [
    '簡易ビューアー',
    'リンクのページ',
    '表紙',
    '回のリンク集',
    'コミュニティのトップページ',
    '作者のページ',
    'リファラー',
    '付箋',
  ]) {
    expect(description).not.toContain(word)
  }
})
