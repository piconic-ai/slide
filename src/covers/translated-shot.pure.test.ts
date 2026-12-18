import { expect, test } from 'vitest'
import { afterReply, shotTranslation } from './translated-shot'

test.each([
  ['language', ['Body'], 'not-needed', 'same-language'],
  ['language', ['本文'], 'not-needed', 'other-language'],
  ['failed', ['本文'], 'unavailable', 'failed'],
  ['limit', ['本文'], 'unavailable', 'limit'],
] as const)(
  'F50-AC240 F50-AC243 F50-AC250 F50-AC258 Given %s for %j, When translation stops, Then the shot is %s with reason %s',
  (reason, sentences, kind, expected) => {
    const result = shotTranslation(
      { kind: 'untranslated', reason },
      sentences,
      'en',
    )
    expect(result).toEqual({ kind, reason: expected })
  },
)

const pending = { origin: 'https://deck.example', id: 'shot-a', page: 2 }
const reply = (data: unknown) => ({
  fromFrame: true,
  origin: pending.origin,
  data,
})
const ack = reply({ type: 'slide:translated', id: pending.id })
const page = reply({ type: 'slide:page', page: 2 })
const turn = reply({ type: 'slide:page', page: 1 })

test('F50-AC169 F50-AC190 Given an application, When replies arrive, Then only the matching acknowledgement followed by the same page permits a shot', () => {
  for (const other of [
    page,
    { ...ack, fromFrame: false },
    { ...ack, origin: 'https://other.example' },
    reply({ type: 'slide:translated', id: 'old' }),
  ])
    expect(afterReply('applying', pending, other)).toBe('applying')
  const check = afterReply('applying', pending, ack)
  expect(check).toBe('checking')
  expect(afterReply(check, pending, ack)).toBe(check)
  const ready = afterReply(check, pending, page)
  expect(ready).toBe('ready')
  expect(afterReply(ready, pending, ack)).toBe(ready)
})

test('F50-AC190 Given a page turn, When late replies arrive, Then the shot stays unavailable', () => {
  for (const state of ['applying', 'checking'] as const) {
    const stopped = afterReply(state, pending, turn)
    expect(stopped).toBe('unavailable')
    expect(afterReply(stopped, pending, ack)).toBe(stopped)
    expect(afterReply(stopped, pending, page)).toBe(stopped)
  }
})
