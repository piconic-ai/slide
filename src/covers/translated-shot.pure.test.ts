import { expect, test } from 'vitest'
import { afterReply, shotTranslation } from './translated-shot'

test.each([
  ['language', 'not-needed'],
  ['failed', 'unavailable'],
  ['limit', 'unavailable'],
] as const)(
  'F50-AC167 F50-AC171 F50-AC187 F50-AC188 Given %s, When translation stops, Then the shot is %s',
  (reason, kind) => {
    expect(shotTranslation({ kind: 'untranslated', reason })).toEqual({ kind })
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
