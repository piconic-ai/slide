import { expect, test } from 'vitest'
import { nextFrameTranslation as next } from './article-frame-translation'
import { proximity } from './article-frame-window'

const key = {
  origin: 'https://deck.example',
  id: 'a',
  page: 3,
  frame: 1,
  document: 0,
  selection: 0,
  target: 'en',
} as const
const caps = { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 40 }
const originals = [' 海  辺 ', 'か\u3099']
const data = { type: 'slide:text', id: 'a', page: 3, texts: originals }

test('F50-AC196: Given a marked article frame, When its document rejects the translation, Then a later ACK cannot show it', () => {
  const request = next(
    { kind: 'waiting-text', key },
    { kind: 'message', data, caps, marked: true },
  )
  expect(request).toMatchObject({ originals, normalized: ['海 辺', 'が'] })
  if (request.kind !== 'asking') throw new Error('Missing request')
  expect(next(request, { kind: 'excluded', request }).kind).toBe('excluded')
  const sent = next(request, { kind: 'answer', request, texts: ['Sea', 'B'] })
  const reject = { type: 'slide:translation-rejected', id: key.id }
  const message = { kind: 'message', caps, data: reject } as const
  expect(next(sent, message)).toBe(sent)
  const failed = next(sent, { ...message, marked: true })
  expect(failed).toMatchObject({ kind: 'failed', reason: 'rejected' })
  const ack = { type: 'slide:translated', id: key.id }
  expect(next(failed, { ...message, data: ack })).toBe(failed)
})

test('F50-AC206: Given nearby article boxes, When a box just touches the viewport, Then only a positive overlap is visible', () => {
  const visible = (top: number) => proximity({ top, bottom: top + 10 }, 100)
  expect(visible(-10)?.visible).toBe(false)
  expect(visible(-9)?.visible).toBe(true)
  expect(visible(99)?.visible).toBe(true)
  expect(visible(100)?.visible).toBe(false)
  expect(visible(NaN)).toBeNull()
})
