import { expect, test } from 'vitest'
import {
  askedWords,
  inLines,
  NO_WORDS,
  sentencesOf,
  shownWords,
} from './shown-words'

const caps = { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 1000 }

test('F50-AC306: Given names in Japanese, in Latin letters and in both, When a page is read in English or in Japanese, Then those with Japanese letters are asked for in English, each once, and none in Japanese', () => {
  const name = [
    'しもきた LT ナイト',
    'Workers Meetup',
    '函館',
    '函館',
    '#12',
    '',
  ]
  const words = { name, text: [] }
  expect(askedWords(words, 'en', caps).name).toEqual([
    'しもきた LT ナイト',
    '函館',
  ])
  expect(askedWords(words, 'ja', caps).name).toEqual([])
})

test('F50-AC309: Given what communities say of themselves in two languages, When a page is read in either, Then what is in the other is asked for', () => {
  const text = [
    'スライドを作る人の集まり',
    'People who make slides',
    '読'.repeat(101),
    ' ',
  ]
  const words = { name: [], text }
  expect(askedWords(words, 'en', caps).text).toEqual([
    'スライドを作る人の集まり',
  ])
  expect(askedWords(words, 'ja', caps).text).toEqual(['People who make slides'])
})

test('F50-AC308: Given a name that is kept, one that stays as it is, and one that is not kept, When they are shown, Then only the first has another beside its own', () => {
  const kept = {
    ...NO_WORDS,
    name: new Map([
      ['函館', 'Hakodate'],
      ['夜の会', '夜の会'],
    ]),
  }
  expect(shownWords('函館', kept)).toEqual({
    text: 'Hakodate',
    original: '函館',
  })
  expect(shownWords('夜の会', kept)).toEqual({ text: '夜の会' })
  expect(shownWords('朝の会', kept)).toEqual({ text: '朝の会' })
  // A text of the same words is another matter.
  expect(shownWords('函館', kept, 'text')).toEqual({ text: '函館' })
  expect(shownWords('函館', undefined)).toEqual({ text: '函館' })
})

test('F50-AC309: Given a text in paragraphs, When its lines are translated, Then each comes where it was, and empty lines stay', () => {
  const text = 'スライドを作る人の集まり。\r\n\n 毎月、 函館で会います。\n'
  const sentences = sentencesOf(text)
  expect(sentences).toEqual([
    'スライドを作る人の集まり。',
    '毎月、 函館で会います。',
  ])
  expect(inLines(text, ['People who\nmake slides.', 'We meet monthly.'])).toBe(
    'People who make slides.\n\nWe meet monthly.\n',
  )
  expect(sentencesOf(' \n')).toEqual([])
  expect(inLines('', [])).toBe('')
})
