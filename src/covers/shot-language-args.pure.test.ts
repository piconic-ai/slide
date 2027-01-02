import { expect, test } from 'vitest'
import { nextFrameState, shotFrame } from './shot-frame'
import { shotTranslation } from './translated-shot'

const frame = shotFrame('https://viewer.example', 'https://deck.example', {
  kind: 'cover',
  deploymentId: '12345678-1234-4234-8234-123456789abc',
})!
const caps = { maxSentences: 2, maxSentenceChars: 4, maxTotalChars: 8 }
const id = 'shot-a'
const skip = { kind: 'not-needed', reason: 'same-language' }

test.each([
  ['ja', ['Body'], { kind: 'texts', id, texts: ['Body'] }],
  ['ja', ['本文'], skip],
  ['ja', ['Body', '本文'], skip],
  ['en', ['Body'], skip],
  ['en', ['本文'], { kind: 'texts', id, texts: ['本文'] }],
  ['ja', ['Body', 'Body'], { kind: 'texts', id, texts: ['Body', 'Body'] }],
  ['ja', ['Hi!'], { kind: 'texts', id, texts: ['Hi!'] }],
  ['en', ['Hi!'], skip],
  ['ja', ['안녕'], skip],
  ['ja', ['Мир'], skip],
  ['ja', [], { kind: 'not-needed', reason: 'no-text' }],
] as const)(
  'F50-AC240: Given target %s and frame texts %j, When the frame replies, Then the shot receives %j',
  (language, texts, expected) => {
    const data = { type: 'slide:text', page: 1, id, texts }
    const reply = { fromFrame: true, origin: frame.origin, data }
    const state = { kind: 'text', id } as const
    expect(nextFrameState(state, frame, reply, 'a', caps, language)).toEqual(
      expected,
    )
  },
)

test.each([
  ['ja', '本文', 'same-language'],
  ['ja', 'Bonjour', 'other-language'],
  ['en', 'Body', 'same-language'],
  ['en', '本文', 'other-language'],
] as const)(
  'F50-AC240: Given target %s and text %s, When translation declines by language, Then the reason is %s',
  (language, text, reason) => {
    const refusal = { kind: 'untranslated', reason: 'language' } as const
    expect(shotTranslation(refusal, [text], language)).toEqual({
      kind: 'not-needed',
      reason,
    })
  },
)
