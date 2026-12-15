import { expect, test } from 'vitest'
import { displayedTitle, viewerTextRequest } from './viewer-text-translation'

const caps = { maxSentences: 1, maxSentenceChars: 3, maxTotalChars: 3 }

test.each([null, '', '  ', '🌊', 'Hi', '星🌊🌊🌊', '星星\u0344'])(
  'F50-AC98 F50-AC103 F50-AC114: Given a missing, unnecessary or oversized title %j, When opening in English, Then no title is held or sent',
  (title) => {
    expect(viewerTextRequest(title, 'en', caps)).toBeNull()
  },
)

test('F50-AC102 F50-AC121: Given disabled translation, When opening a Japanese title, Then even a translatable title is skipped', () => {
  expect(viewerTextRequest('星', 'en', null)).toBeNull()
})

test('F50-AC99 F50-AC103: Given titles at the code point limit, When checking both languages, Then only the raw foreign title is requested', () => {
  expect(viewerTextRequest(' 星🌊', 'en', caps)).toEqual([' 星🌊'])
  expect(viewerTextRequest(' 星🌊', 'ja', caps)).toBeNull()
  expect(viewerTextRequest('Hi🌊', 'ja', caps)).toEqual(['Hi🌊'])
  expect(viewerTextRequest('Ж', 'ja', caps)).toBeNull()
})

const original = {
  heading: '星 - @空 - 🌊',
  tab: '星 - @空 - 🌊 - @a-b - slide.community',
}

test('F50-AC96 F50-AC115: Given separators inside a title, When a translation contains markup, Then both titles keep literal text and the tab retains its suffix', () => {
  const heading = '<b>Sky</b> - 🌊'
  expect(displayedTitle(original, [heading])).toEqual({
    heading,
    tab: heading + ' - @a-b - slide.community',
  })
})

test.each([null, [], [''], [' \n'], ['a', 'b']].map((answer) => ({ answer })))(
  'F50-AC96 F50-AC114: Given an absent or invalid answer $answer, When restoring the title, Then both originals are intact',
  ({ answer }) => {
    expect(displayedTitle(original, answer)).toEqual(original)
  },
)
