/// <reference types="vite/client" />
import { expect, it } from 'vitest'
import { historyStrings, isDraft } from '../document'
import markdown from '../handed-over/external-transmission.md?raw'
import {
  externalTransmission,
  translationRevision,
} from './external-transmission'

it('F50-AC122: Given the external transmission notice, When the Cloudflare purposes are compared, Then both name the same public content sent for translation', () => {
  const purpose = externalTransmission.rows.find((row) =>
    row.destination.startsWith('Cloudflare'),
  )?.purpose
  const row = markdown
    .split('\n')
    .find((line) => line.startsWith('| Cloudflare'))
  expect(row?.split('|')[3]?.trim()).toBe(purpose)
  expect(purpose).toContain(
    '公開スライドの各ページの文字、題名、説明、公開した記事の本文',
  )
})

it('F50-AC122: Given an undated revision, When the published notice is read, Then its history omits the draft', () => {
  expect(translationRevision.date.trim()).toBe('')
  expect(isDraft(externalTransmission)).toBe(false)
  expect(historyStrings(externalTransmission).join('\n')).not.toContain(
    translationRevision.summary,
  )
  for (const entry of externalTransmission.history) {
    expect(entry.date.trim()).not.toBe('')
  }
})
