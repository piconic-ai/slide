import { expect, test } from 'vitest'
import {
  descriptionHoldMark,
  holdsTitle,
  viewerTextRequest,
} from './viewer-text-translation'

const caps = { maxSentences: 1, maxSentenceChars: 9, maxTotalChars: 10 }
const view = {
  coverFace: null,
  translation: { caps },
  title: 'Stars',
  description: '夜空。\n星を見る。',
}

test('F50-AC100 F50-AC101: Given a multiline description at the limit, When only the description needs translation, Then it is held and requested as one raw item', () => {
  expect(holdsTitle(view, 'en')).toBe(false)
  expect(descriptionHoldMark(view, 'en')).toBe('')
  expect(viewerTextRequest(view.description, 'en', caps)).toEqual([
    view.description,
  ])
})

test.each([null, '', ' \n', 'Stars', 'Ж', '🌊'])(
  'F50-AC101 F50-AC103: Given a description %j, When only the title needs translation, Then the description is neither held nor sent',
  (description) => {
    const deck = { ...view, title: '星', description }
    expect(holdsTitle(deck, 'en')).toBe(true)
    expect(descriptionHoldMark(deck, 'en')).toBeUndefined()
    expect(viewerTextRequest(description, 'en', caps)).toBeNull()
  },
)

test.each([{ translation: null }, { coverFace: { imageUrl: null } }])(
  'F50-AC102 F50-AC121: Given an excluded viewer %j, When opening a foreign description, Then no hold marks it for translation',
  (change) => {
    expect(descriptionHoldMark({ ...view, ...change }, 'en')).toBeUndefined()
  },
)

test.each([
  { description: '星', limits: { maxSentences: 0 } },
  { description: '星🌊', limits: { maxSentenceChars: 1 } },
  { description: '星  空', limits: { maxTotalChars: 3 } },
  { description: '星\u0344', limits: { maxSentenceChars: 2 } },
])(
  'F50-AC100 F50-AC114: Given $description over $limits before or after normalization, When checking the description, Then it is neither held nor sent',
  ({ description, limits }) => {
    const translation = { caps: { ...caps, ...limits } }
    const deck = { ...view, description, translation }
    expect(descriptionHoldMark(deck, 'en')).toBeUndefined()
    expect(viewerTextRequest(description, 'en', translation.caps)).toBeNull()
  },
)
