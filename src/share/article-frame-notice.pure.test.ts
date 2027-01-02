import { expect, test } from 'vitest'
import { renderArticle, type Embed } from '../articles/markdown'
import { noticeCandidates } from './viewer-translation-candidates'
import { frameNotice } from './viewer-translation-notice'

test.each([
  [[], 'hidden'],
  [['hidden', 'hidden'], 'hidden'],
  [['reserved'], 'reserved'],
  [['hidden', 'reserved'], 'reserved'],
  [['shown'], 'shown'],
  [['reserved', 'shown', 'hidden'], 'shown'],
  [['shown', 'shown', 'reserved'], 'shown'],
] as const)(
  'F50-AC225 F50-AC226: Given frame states %j, When combined, Then the row is %s',
  (states, expected) => {
    expect(frameNotice(states)).toBe(expected)
  },
)

const origin = 'https://slide.example'
function embedded(embed: Embed) {
  return renderArticle(origin + '/@owner/talk/3', {
    lang: 'en',
    origin,
    embeds: new Map([['owner/talk/3', embed]]),
  })
}

const frame = embedded({ kind: 'own-frame', frameOrigin: 'https://d.example' })
const prose = '<p>星空</p>'
const view = {
  title: '空',
  description: '',
  coverFace: null,
  translation: {
    caps: { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 500 },
  },
  article: { status: 'published', html: frame },
} as const

test.each([
  ['a frame alone', {}, true, ['title', 'article-frame']],
  [
    'prose alone',
    { article: { status: 'published', html: prose } },
    true,
    ['title', 'article'],
  ],
  [
    'both',
    { article: { status: 'published', html: frame + prose } },
    true,
    ['title', 'article', 'article-frame'],
  ],
  ['no article', { article: null }, true, ['title']],
  ['a cover', { coverFace: { imageUrl: null } }, true, []],
  ['translation off', { translation: null }, true, []],
  ['a non-public deck', {}, false, ['title']],
  [
    'a frame in a draft',
    { article: { status: 'draft', html: frame } },
    true,
    ['title'],
  ],
  [
    'an incomplete marker',
    {
      article: { status: 'published', html: '<div data-article-frame></div>' },
    },
    true,
    ['title'],
  ],
] as const)(
  'F50-AC225: Given %s, When the viewer checks the article, Then only eligible candidates reserve space',
  (_, fields, publicDeck, expected) => {
    expect(noticeCandidates({ ...view, ...fields }, 'en', publicDeck)).toEqual(
      expected,
    )
  },
)

test.each([
  ['ja', '空', []],
  ['en', '空', ['title', 'article-frame']],
  ['en', 'Sky', []],
  ['en', null, []],
] as const)(
  'F50-AC39 F50-AC225: Given a reader in %s and title %j, When an article embeds a page, Then the title determines initial frame eligibility',
  (lang, title, expected) => {
    expect(noticeCandidates({ ...view, title }, lang, true)).toEqual(expected)
  },
)

test.each([
  ['en', '星空', true, ['article-page']],
  ['en', 'Stars', true, []],
  ['ja', 'Stars', true, ['article-page']],
  ['ja', '星空', true, []],
  ['en', '星空', false, []],
] as const)(
  'F50-AC279 F50-AC319: Given a reader in %s, and a page of other slides named %j in an article, When pictures are taken in other languages (%s), Then the place of the mark is kept only where one may come',
  (lang, title, translatedCovers, expected) => {
    const imageUrl = '/covers/12345678-1234-4123-8123-123456789abc/3.jpg'
    const html = embedded({ kind: 'other', imageUrl, title, author: null })
    const article = { status: 'published', html } as const
    const asked = { ...view, title: null, article, translatedCovers }
    expect(noticeCandidates(asked, lang, true)).toEqual(expected)
  },
)
