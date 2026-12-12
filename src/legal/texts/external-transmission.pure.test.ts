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

it('Given the revision history, When read, Then its last line is the one about translation', () => {
  expect(externalTransmission.history.at(-1)).toEqual({
    date: '2026年12月12日',
    summary: '自動翻訳のための送信について追記',
  })
})
