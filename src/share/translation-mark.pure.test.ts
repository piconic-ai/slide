import { expect, it } from 'vitest'
import { nextTranslationMark } from './translation-mark'

const unseen = {
  choice: { kind: 'auto-unseen' },
  notice: 'hidden',
  waiting: false,
} as const
const seen = { ...unseen, choice: { kind: 'auto-seen' } } as const

it('F50-AC277 Given a reserved place, When the first translation appears, Then the switch is on', () => {
  expect(nextTranslationMark('place', { ...seen, notice: 'shown' })).toBe('on')
})

it('F50-AC277 Given translation is on, When a page has no translation, Then the switch stays on', () => {
  expect(nextTranslationMark('on', seen)).toBe('on')
})

it('F50-AC278 Given translation is on, When the reader selects original then auto, Then the switch turns off then on', () => {
  const original = nextTranslationMark('on', {
    choice: { kind: 'original' },
    notice: 'shown',
    waiting: true,
  })
  expect(original).toBe('off')
  expect(nextTranslationMark(original, seen)).toBe('on')
})

it('F50-AC162 Given slides that have never been translated, When the reader wants the lists under them in their own words, Then there is still no switch, and there is one where a translation was expected', () => {
  const original = { ...unseen, choice: { kind: 'original' } } as const
  expect(nextTranslationMark('absent', original)).toBe('absent')
  expect(nextTranslationMark('place', original)).toBe('off')
})

it('F50-AC279 Given a translation is expected, When the expectation ends, Then the place stays reserved', () => {
  const place = nextTranslationMark('absent', { ...unseen, notice: 'reserved' })
  expect(place).toBe('place')
  expect(nextTranslationMark(place, unseen)).toBe('place')
})

it('F50-AC279 Given no expectation, When there is no wait, Then the mark stays absent', () => {
  expect(nextTranslationMark('absent', unseen)).toBe('absent')
})

it('F50-AC279 Given no expectation, When the wait persists, Then the mark takes a place', () => {
  expect(nextTranslationMark('absent', { ...unseen, waiting: true })).toBe(
    'place',
  )
})
