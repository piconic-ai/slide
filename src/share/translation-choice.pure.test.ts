import { expect, it } from 'vitest'
import {
  choiceAllowsTranslation,
  INITIAL_TRANSLATION_CHOICE,
  nextTranslationChoice,
  type TranslationChoice,
  type TranslationChoiceEvent,
} from './translation-choice'
import { parseTranslationChoiceDetail } from './viewer-translation-events'

it('F50-AC86: Given a new viewer When reading the initial choice Then no translation has been shown', () => {
  expect(INITIAL_TRANSLATION_CHOICE).toEqual({ kind: 'auto-unseen' })
})

type Kind = TranslationChoice['kind']

const unseen = { kind: 'auto-unseen' } as const
const seen = { kind: 'auto-seen' } as const
const original = (wasSeen: boolean) => ({ kind: 'original', wasSeen }) as const

it.each<[TranslationChoice, TranslationChoiceEvent['kind'], TranslationChoice]>(
  [
    [unseen, 'shown', seen],
    [unseen, 'original', original(false)],
    [seen, 'shown', seen],
    [seen, 'original', original(true)],
    [original(true), 'shown', original(true)],
    [original(true), 'original', original(true)],
    [original(false), 'original', original(false)],
  ],
)(
  'F50-AC86: Given %j When receiving %s Then the choice is %j',
  (choice, event, expected) => {
    const next = nextTranslationChoice(choice, { kind: event })
    expect(next).toEqual(expected)
    if (expected.kind === choice.kind) expect(next).toBe(choice)
  },
)

it.each<[Kind, boolean]>([
  ['auto-unseen', true],
  ['auto-seen', true],
  ['original', false],
])(
  'F50-AC86: Given %s When opening vertical reading Then translation is allowed: %s',
  (kind, allowed) => {
    expect(choiceAllowsTranslation({ kind })).toBe(allowed)
  },
)

it.each(['auto-unseen', 'auto-seen', 'original'])(
  'F50-AC86: Given %s with an extra key When parsing the detail Then only the choice remains',
  (kind) => {
    const detail = { kind, extra: true }
    expect(parseTranslationChoiceDetail(detail)).toEqual({ kind })
  },
)

it.each([
  { detail: null },
  { detail: Object.assign([], { kind: 'original' }) },
  { detail: 'original' },
  { detail: {} },
  { detail: { kind: 'auto' } },
  { detail: { kind: 1 } },
])(
  'F50-AC86: Given invalid detail $detail When parsing it Then no choice is returned',
  ({ detail }) => {
    expect(parseTranslationChoiceDetail(detail)).toBeNull()
  },
)
