import { expect, it } from 'vitest'
import { historyStrings, isDraft, isEffectiveDate } from '../document'
import {
  externalTransmission,
  translationRevision,
} from './external-transmission'

it('F50-AC122: Given the external transmission notice, When the Cloudflare purpose is read, Then it includes slide titles, descriptions and published articles', () => {
  const purpose = externalTransmission.rows.find((row) =>
    row.destination.startsWith('Cloudflare'),
  )?.purpose
  expect(purpose).toContain(
    '公開スライドの各ページの文字、題名、説明、公開した記事の本文',
  )
})

it('F50-AC122: Given the translation revision, When the published notice is read, Then its history omits the draft until it has a valid date', () => {
  expect(isDraft(externalTransmission)).toBe(false)
  const { date, summary } = translationRevision
  if (date.trim() === '') {
    const history = historyStrings(externalTransmission).join('\n')
    expect(history).not.toContain(summary)
  } else {
    expect(isEffectiveDate(date)).toBe(true)
    expect(externalTransmission.history).toContainEqual(translationRevision)
  }
  for (const entry of externalTransmission.history) {
    expect(entry.date.trim()).not.toBe('')
  }
})
