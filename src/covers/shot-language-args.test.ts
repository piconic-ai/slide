import { expect, test, vi } from 'vitest'
import type { TranslationLimitsOn } from '../translations/limits'
import { deckIdSchema } from '../decks/deck-id'
import * as routes from '../translations/shared-routes'
import { readModelInput } from '../translations/test-model'
import { translateShotTexts } from './translated-shot-routes'

const limits: TranslationLimitsOn = {
  kind: 'on',
  monthlyBudgetUnits: 1,
  authorMonthlyBudgetUnits: 1,
  unitsPerMillionChars: 1,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  caps: { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 30 },
}

const source = {
  ownerUserId: 'owner',
  deckId: deckIdSchema.parse('talk'),
  target: { kind: 'cover', deploymentId: 'version' },
} as const

test('F50-AC240: Given a Japanese target, When translating English, Japanese and French text, Then only English yields a translation and Japanese skips the model', async () => {
  const requests: ReturnType<typeof readModelInput>[] = []
  const ports = vi.spyOn(routes, 'translationPorts').mockReturnValue({
    find: async () => null,
    reserve: async () => true,
    save: async () => {},
    ask: async (messages) => {
      const input = readModelInput(messages)
      requests.push(input)
      return input.pages[0].texts[0] === 'Body'
        ? '{"page":1,"source":"en","texts":["本文"]}'
        : '{"page":1,"source":"other","texts":[]}'
    },
  })
  try {
    const translate = (text: string) =>
      translateShotTexts({} as Env, limits, source, [text], 'ja')
    expect(await translate('Body')).toEqual({
      kind: 'translated',
      texts: ['本文'],
    })
    expect(await translate('本文')).toEqual({
      kind: 'not-needed',
      reason: 'same-language',
    })
    expect(await translate('Bonjour')).toEqual({
      kind: 'not-needed',
      reason: 'other-language',
    })
    expect(requests).toEqual([
      { target: 'ja', pages: [{ page: 1, texts: ['Body'] }] },
      { target: 'ja', pages: [{ page: 1, texts: ['Bonjour'] }] },
    ])
  } finally {
    ports.mockRestore()
  }
})
