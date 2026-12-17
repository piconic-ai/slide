import { expect, test } from 'vitest'
import {
  type FrameState,
  nextFrameTranslation as next,
} from './article-frame-translation'

const caps = { maxSentences: 2, maxSentenceChars: 3, maxTotalChars: 4 }
const key = {
  frame: 1,
  origin: 'https://d-public.example',
  document: 0,
  selection: 0,
  target: 'en',
  page: 2,
  id: 'a',
} as const
const initial: FrameState = { kind: 'waiting-page', key }
const page = { type: 'slide:page', page: 2 }
const text = { type: 'slide:text', page: 2, id: 'a', texts: ['日本語'] }
const ack = { type: 'slide:translated', id: 'a' }
const message = (state: FrameState, data: unknown) =>
  next(state, { kind: 'message', data, caps })
const waiting = message(initial, page)
const ask = (state: FrameState, texts = text.texts) => {
  const request = message(state, { ...text, id: state.key.id, texts })
  if (request.kind !== 'asking') throw new Error('Expected a request')
  return request
}
const request = ask(waiting)
const answer = { kind: 'answer', request, texts: ['Japanese'] } as const
const applying = next(request, answer)
const translated = message(applying, ack)

test('F50-AC206: Given a frame, When messages repeat or arrive early, Then only the matching acknowledgement completes the translation once', () => {
  expect(message(initial, text)).toBe(initial)
  expect(waiting.kind).toBe('waiting-text')
  expect(message(waiting, { ...text, id: 'old' })).toBe(waiting)
  expect(message(waiting, { ...text, page: 3 })).toBe(waiting)
  expect(message(request, ack)).toBe(request)
  expect(message(request, text)).toBe(request)
  expect(applying).toMatchObject({ kind: 'waiting-ack', texts: answer.texts })
  expect(next(applying, answer)).toBe(applying)
  expect(message(applying, { ...ack, id: 'old' })).toBe(applying)
  expect(translated.kind).toBe('translated')
  expect(message(translated, ack)).toBe(translated)
  expect(message(translated, page)).toBe(translated)
})

test.each([
  [[], 'excluded'],
  [['abc'], 'excluded'],
  [null, 'failed'],
  [[1], 'failed'],
  [[' '], 'failed'],
  [['日本語', '文'], 'asking'],
  [['日本語文'], 'failed'],
  [['日本語', '文章'], 'failed'],
  [['日', '本', '語'], 'failed'],
] as const)(
  'F50-AC206: Given a matching extraction, When checking %j, Then the result is %s',
  (texts, kind) => {
    const result = message(waiting, { ...text, texts })
    expect(result.kind).toBe(kind)
    if (kind === 'failed') expect(result).toMatchObject({ reason: 'invalid' })
  },
)

test.each([
  ['ja', 'abc', '文'],
  ['en', '文', 'abc'],
] as const)(
  'F50-AC206, F50-AC227: Given two frames in either language, When answers arrive in reverse order, Then each frame translates once on arrival',
  (target, original, translation) => {
    const requests = ['a', 'b'].map((id, frame) => {
      const start = { ...initial, key: { ...key, target, frame, id } }
      return ask(message(start, page), [original])
    })
    for (const pending of requests.reverse()) {
      const event = { ...answer, request: pending, texts: [translation] }
      const sent = next(pending, event)
      expect(sent).toMatchObject({ kind: 'waiting-ack', texts: [translation] })
      expect(next(sent, event)).toBe(sent)
      const done = message(sent, { ...ack, id: pending.key.id })
      expect(done.kind).toBe('translated')
    }
  },
)

test('F50-AC206: Given an active request, When the page changes or a wait expires, Then that generation ends without retry', () => {
  for (const state of [initial, waiting, request, applying]) {
    const moved = message(state, { ...page, page: 3 })
    expect(moved).toMatchObject({ kind: 'failed', reason: 'page' })
    expect(message(moved, page)).toBe(moved)
    const late = next(state, { kind: 'timeout', pending: state })
    expect(late).toMatchObject({ kind: 'failed', reason: 'timeout' })
    expect(next(late, answer)).toBe(late)
  }
  expect(next(request, { ...answer, texts: null })).toMatchObject({
    reason: 'unknown',
  })
  for (const texts of [[], ['a', 'b']])
    expect(next(request, { ...answer, texts })).toMatchObject({
      reason: 'count',
    })
})

test('F50-AC213: Given original was selected, When the frame reloads and resumes, Then old results cannot apply', () => {
  const stop = next(request, { kind: 'choice', automatic: false, id: 'b' })
  const loaded = next(stop, { kind: 'load', id: 'c' })
  expect(loaded.kind).toBe('original')
  expect(message(loaded, page)).toBe(loaded)
  expect(next(loaded, answer)).toBe(loaded)
  const resume = next(loaded, { kind: 'choice', automatic: true, id: 'd' })
  expect(resume.key).toMatchObject({ selection: 2, document: 1 })
  const fresh = message(resume, page)
  expect(message(fresh, text)).toBe(fresh)
  const other = ask({ ...waiting, key: { ...key, frame: 2 } })
  expect(next(other, answer)).toBe(other)
})
