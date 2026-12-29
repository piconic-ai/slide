import { expect, test } from 'vitest'
import { noticeCandidates } from './viewer-translation-candidates'
import {
  type NoticeText,
  viewerTranslationNotice,
} from './viewer-translation-notice'

const view = {
  title: 'Sky',
  description: '',
  article: null,
  coverFace: null,
  translation: {
    caps: { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 500 },
  },
}
const article = { status: 'published', html: '<p>星空</p>' } as const
const unseen = { kind: 'auto-unseen' } as const
const seen = { kind: 'auto-seen' } as const

test.each([
  ['title', { title: '星空' }],
  ['description', { description: '星空' }],
  ['article', { article }],
] as const)(
  'F50-AC123 F50-AC278: Given only a %s candidate, When it shows a translation after the frame fails, Then the pending candidate reports a translation to the mark',
  (name, fields) => {
    const candidates = noticeCandidates({ ...view, ...fields }, 'en', true)
    expect(candidates).toEqual([name])
    const pending = new Set(candidates)
    expect(viewerTranslationNotice(unseen, 'hidden', false, pending)).toBe(
      'reserved',
    )
    expect(viewerTranslationNotice(seen, 'hidden', true, pending)).toBe('shown')
  },
)

test.each([
  ['same language and empty description', view],
  ['disabled translation', { ...view, article, translation: null }],
  ['draft', { ...view, article: { ...article, status: 'draft' } }],
  [
    'excluded text',
    { ...view, article: { ...article, html: '<pre>星</pre>' } },
  ],
  ['same language article', { ...view, article: { ...article, html: 'Sky' } }],
] as const)(
  'F50-AC123: Given %s, When the server checks the text, Then it does not reserve a place for the mark',
  (_, data) => {
    expect(noticeCandidates(data, 'en', true)).toEqual([])
  },
)

test('F50-AC123: Given a viewer with title and description holds, When the deck is not public, Then only the article is excluded from the reservation', () => {
  const data = { ...view, title: '星', description: '空', article }
  expect(noticeCandidates(data, 'en', false)).toEqual(['title', 'description'])
})

test('F50-AC123: Given a distant article, When all other candidates fail, Then the mark receives a pending state until the article also fails', () => {
  const data = { ...view, title: '星', description: '空', article }
  const pending = new Set(noticeCandidates(data, 'en', true))
  expect([...pending]).toEqual(['title', 'description', 'article'])
  pending.delete('title')
  pending.delete('description')
  expect(viewerTranslationNotice(unseen, 'hidden', false, pending)).toBe(
    'reserved',
  )
  pending.delete('article')
  expect(viewerTranslationNotice(unseen, 'hidden', false, pending)).toBe(
    'hidden',
  )
})

test('F50-AC123 F50-AC278: Given only the frame, When it shows a translation and later stops, Then the frame stops reporting a current translation to the mark', () => {
  const pending = new Set<NoticeText>()
  expect(viewerTranslationNotice(unseen, 'reserved', false, pending)).toBe(
    'reserved',
  )
  expect(viewerTranslationNotice(seen, 'shown', false, pending)).toBe('shown')
  expect(viewerTranslationNotice(seen, 'hidden', false, pending)).toBe('hidden')
})

test('F50-AC278: Given translated text and a frame with another candidate pending, When original is selected, Then the mark receives no active translation', () => {
  const pending = new Set<NoticeText>(['article'])
  expect(viewerTranslationNotice(seen, 'shown', true, pending)).toBe('shown')
  expect(
    viewerTranslationNotice({ kind: 'original' }, 'shown', true, pending),
  ).toBe('hidden')
})
