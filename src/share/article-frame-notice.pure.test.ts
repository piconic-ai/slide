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
const image = embedded({ kind: 'own', imageUrl: '/covers/talk/3.jpg' })
const prose = '<p>星空</p>'
const view = {
  title: 'Sky',
  description: '',
  coverFace: null,
  translation: {
    caps: { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 500 },
  },
  article: { status: 'published', html: frame },
} as const

test.each([
  ['a frame alone', {}, true, ['article-frame']],
  [
    'prose alone',
    { article: { status: 'published', html: prose } },
    true,
    ['article'],
  ],
  [
    'both',
    { article: { status: 'published', html: frame + prose } },
    true,
    ['article', 'article-frame'],
  ],
  ['no article', { article: null }, true, []],
  ['a cover', { coverFace: { imageUrl: null } }, true, []],
  ['translation off', { translation: null }, true, []],
  ['a non-public deck', {}, false, []],
  ['an author draft', { article: { status: 'draft', html: image } }, true, []],
  ['a preview', { article: { status: 'published', html: image } }, true, []],
  [
    'a frame in a draft',
    { article: { status: 'draft', html: frame } },
    true,
    [],
  ],
  [
    'an incomplete marker',
    {
      article: { status: 'published', html: '<div data-article-frame></div>' },
    },
    true,
    [],
  ],
] as const)(
  'F50-AC225: Given %s, When the viewer checks the article, Then only eligible candidates reserve space',
  (_, fields, publicDeck, expected) => {
    expect(noticeCandidates({ ...view, ...fields }, 'en', publicDeck)).toEqual(
      expected,
    )
  },
)
