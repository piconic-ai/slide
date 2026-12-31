import { expect, it } from 'vitest'
import { nextTranslationChoice } from './translation-choice'
import {
  parseTranslationRequestDetail,
  parseTranslationStateDetail,
} from './viewer-translation-events'

it.each(['auto-seen', 'auto-unseen'] as const)(
  'F50-AC87, F49-AC65: Given the original chosen at %s, as names around the slides turn back too, When choosing auto Then the choice is what it was',
  (kind) => {
    const original = nextTranslationChoice({ kind }, { kind: 'original' })
    expect(nextTranslationChoice(original, { kind: 'auto' })).toEqual({ kind })
  },
)

it.each(['auto-unseen', 'auto-seen'] as const)(
  'F50-AC87: Given %s When choosing auto Then the same choice object is returned',
  (kind) => {
    const choice = { kind }
    expect(nextTranslationChoice(choice, { kind: 'auto' })).toBe(choice)
  },
)

it.each(['auto', 'original'])(
  'F50-AC84 F50-AC87: Given a %s request with extra keys When parsed Then only the requested kind remains',
  (kind) => {
    expect(parseTranslationRequestDetail({ kind, extra: true })).toEqual({
      kind,
    })
  },
)

it.each([
  { detail: null },
  { detail: Object.assign([], { kind: 'auto' }) },
  { detail: 'original' },
  { detail: {} },
  { detail: { kind: 'unknown' } },
  { detail: { kind: 'shown' } },
  { detail: { kind: 'auto-seen' } },
])(
  'F50-AC84: Given $detail When parsing a request Then it is rejected',
  ({ detail }) => {
    expect(parseTranslationRequestDetail(detail)).toBeNull()
  },
)

it.each([
  { detail: { kind: 'auto-seen', readingShown: true, extra: 1 }, shown: true },
  { detail: { kind: 'original', readingShown: false }, shown: false },
  { detail: { kind: 'auto-unseen' }, shown: false },
  { detail: { kind: 'auto-seen', readingShown: 'true' }, shown: false },
  { detail: { kind: 'auto-seen', readingShown: 1 }, shown: false },
])(
  'F49-AC63: Given $detail When parsing the state Then the choice is preserved and readingShown is $shown',
  ({ detail, shown }) => {
    expect(parseTranslationStateDetail(detail)).toEqual({
      choice: { kind: detail.kind },
      readingShown: shown,
    })
  },
)

it.each([{ detail: null }, { detail: { kind: 'auto', readingShown: true } }])(
  'F49-AC63: Given $detail When parsing the state Then an invalid choice is rejected',
  ({ detail }) => {
    expect(parseTranslationStateDetail(detail)).toBeNull()
  },
)
