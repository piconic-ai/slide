import { expect, test } from 'vitest'
import { MAX_PAGE } from './path'
import {
  answersPending,
  inFullscreen,
  labelToSend,
  pageOfMessage,
  saysTranslated,
  sentencesToSend,
  textsOfResponse,
} from './viewer-translation'

const caps = { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 }
const frame = {}
test.each([
  [frame, frame, false, false, true],
  [null, frame, true, false, true],
  [null, frame, false, true, true],
  [null, frame, false, false, false],
  [{}, frame, false, false, false],
  [null, null, false, false, false],
] as const)(
  'F50-AC31: Given fullscreen and frame state, When checked, Then fullscreen matches the active mode %#',
  (fullscreenElement, frame, pseudo, reading, expected) => {
    expect(inFullscreen({ fullscreenElement, frame, pseudo, reading })).toBe(
      expected,
    )
  },
)

test.each([
  [true, true, 'Notice'],
  [true, false, null],
  [false, true, null],
  [false, false, null],
] as const)(
  'F50-AC31: Given translation and fullscreen state, When choosing the label, Then only a fullscreen translation has text %#',
  (shown, fullscreen, expected) => {
    expect(labelToSend(shown, fullscreen, 'Notice')).toBe(expected)
  },
)
const pending = { id: 'ask-1', page: 2 }
const message = { type: 'slide:text', ...pending }
const answer = { ...message, texts: ['  最初の 文 ', '次の文'] }
const read = (data: unknown) =>
  sentencesToSend(data, pending, { caps, target: 'en' })

test.each([1, 2, MAX_PAGE])(
  'Given a slide:page message with a page, When read, Then the page comes back',
  (page) => {
    expect(pageOfMessage({ type: 'slide:page', page })).toBe(page)
  },
)

test.each([
  { type: 'slide:text', page: 2 },
  ...[0, -1, 1.5, '2', MAX_PAGE + 1].map((page) => ({
    type: 'slide:page',
    page,
  })),
  null,
])(
  'Given a message of another type, or a page that is zero, negative, a fraction, a string or over the largest page, When read, Then there is no page',
  (data) => {
    expect(pageOfMessage(data)).toBeNull()
  },
)

test('Given the answer to the pending request with Japanese sentences and an English reader, When read, Then the sentences come back as they were sent, white space kept', () => {
  expect(read(answer)).toEqual(answer.texts)
})

test('Given an answer with another id, When read, Then there is nothing to send', () => {
  expect(read({ ...answer, id: 'ask-2' })).toBeNull()
})

test('Given an answer for another page, When read, Then there is nothing to send', () => {
  expect(read({ ...answer, page: 3 })).toBeNull()
})

test.each([{}, { texts: '文' }, { texts: ['文', 2] }, { texts: null }])(
  'Given an answer whose texts are not a list of strings, When read, Then there is nothing to send',
  (fields) => {
    expect(read({ ...message, ...fields })).toBeNull()
  },
)

test('Given an answer with no sentences, When read, Then there is nothing to send', () => {
  expect(read({ ...message, texts: [] })).toBeNull()
  expect(read({ ...message, texts: ['文', '  '] })).toBeNull()
})

test('F50-AC20: Given an answer with more sentences than the cap, When read, Then there is nothing to send', () => {
  expect(read({ ...message, texts: ['一', '二', '三', '四'] })).toBeNull()
})

test('F50-AC20: Given an answer with a sentence over its cap, or over the total, When read, Then there is nothing to send', () => {
  const full = '文'.repeat(20)
  expect(read({ ...message, texts: [full + ' '] })).toBeNull()
  expect(read({ ...message, texts: [full, full, '文'] })).toBeNull()
})

test('F50-AC5: Given Japanese sentences and a Japanese reader, When read, Then there is nothing to send', () => {
  expect(sentencesToSend(answer, pending, { caps, target: 'ja' })).toBeNull()
})

test('Given a slide:translated message with the pending id, When read, Then it says translated, and with another id it does not', () => {
  expect(
    saysTranslated({ type: 'slide:translated', id: pending.id }, pending),
  ).toBe(true)
  expect(
    saysTranslated({ type: 'slide:translated', id: 'ask-2' }, pending),
  ).toBe(false)
  expect(saysTranslated(answer, pending)).toBe(false)
})

test('Given the API answered with as many texts as were sent, When read, Then they come back', () => {
  const texts = ['First', 'Second']
  expect(textsOfResponse({ translated: true, texts }, 2)).toEqual(texts)
})

test.each([
  { translated: false },
  { translated: true, texts: ['First'] },
  { translated: true, texts: ['First', 2] },
  null,
])(
  'Given the API answered that it did not translate, or with another number of texts, or with something that is not a string, or not an object, When read, Then there are no texts',
  (body) => {
    expect(textsOfResponse(body, 2)).toBeNull()
  },
)

test('F50-AC33: Given the slides answered the question that was asked, When the answer holds sentences that are not worth translating, Then it still counts as the answer', () => {
  const pending = { id: 'a', page: 2 }
  expect(
    answersPending(
      { type: 'slide:text', id: 'a', page: 2, texts: ['Hello'] },
      pending,
    ),
  ).toBe(true)
  expect(
    answersPending({ type: 'slide:text', id: 'a', page: 2, texts: 5 }, pending),
  ).toBe(true)
})

test.each([
  ['another request', { type: 'slide:text', id: 'b', page: 2, texts: [] }],
  ['another page', { type: 'slide:text', id: 'a', page: 3, texts: [] }],
  ['another message', { type: 'slide:page', id: 'a', page: 2 }],
  ['no message at all', null],
])(
  'F50-AC33: Given %s, When it arrives, Then it does not answer the question',
  (_name, data) => {
    expect(answersPending(data, { id: 'a', page: 2 })).toBe(false)
  },
)
