import { expect, test } from 'vitest'
import { createTranslationGate } from './viewer-translation-settle'
import { displayGate, nextDisplay } from './viewer-translation-stream'

const current = { id: 'a', page: 1 }
const ask = { ...current, kind: 'ask' } as const
const extracting = nextDisplay({ kind: 'idle' }, ask, 0)
const send = { ...current, kind: 'send', key: 'sky' } as const
const waiting = nextDisplay(extracting, send, 10)
const apply = { ...send, kind: 'apply' } as const
const applying = nextDisplay(waiting, apply, 40_000)
const shown = { ...current, kind: 'shown' } as const

test('F50-AC196 F50-AC201 F50-AC202: Given a current page, When a neighbour finishes or the page changes, Then only the live request controls the wait', () => {
  expect(extracting.kind).toBe('extracting')
  expect(nextDisplay(extracting, ask, 500)).toEqual(extracting)
  expect(nextDisplay(extracting, { ...ask, id: 'b' }, 500)).toMatchObject({
    since: 0,
    deadline: 30_000,
  })
  expect(waiting.kind).toBe('waiting')
  expect(displayGate(waiting)).toBe(true)
  expect(nextDisplay(waiting, ask, 500)).toEqual(waiting)
  expect(nextDisplay(waiting, send, 20)).toEqual(waiting)
  expect(nextDisplay(waiting, shown, 20)).toBe(waiting)
  expect(nextDisplay(waiting, { ...apply, key: 'sea' }, 20)).toBe(waiting)
  expect(applying).toMatchObject({ kind: 'applying', since: 0 })
  expect(nextDisplay(applying, send, 40_001)).toEqual(applying)
  expect(nextDisplay(applying, apply, 40_001)).toEqual(applying)
  const late = nextDisplay(applying, { ...current, kind: 'excluded' }, 40_001)
  expect(late).toEqual(applying)
  expect(nextDisplay(late, shown, 40_002)).toEqual({ ...shown, key: 'sky' })
  expect(nextDisplay(applying, { ...shown, page: 2 }, 40_001)).toBe(applying)
  expect(nextDisplay(applying, { ...shown, id: 'b' }, 40_001)).toBe(applying)
  const next = nextDisplay(applying, { ...ask, id: 'b', page: 2 }, 40_010)
  expect(next).toMatchObject({ since: 40_010, deadline: 70_010 })
  expect(nextDisplay(next, shown, 40_011)).toBe(next)
  expect(displayGate(next)).toBe(true)
  const done = nextDisplay(applying, shown, 40_012)
  expect(done.kind).toBe('shown')
  expect(nextDisplay(done, { ...current, kind: 'failed' }, 40_013)).toEqual(
    done,
  )
  expect(nextDisplay(done, apply, 40_013)).toBe(done)
})

test('F50-AC202: Given extraction or application without a reply, When its own 30 seconds expire, Then the wait ends and late replies cannot revive it', () => {
  for (const [state, end] of [
    [extracting, 30_000],
    [applying, 70_000],
  ] as const) {
    const check = { ...current, kind: 'check' } as const
    expect(nextDisplay(state, check, end - 1)).toBe(state)
    const expired = nextDisplay(state, check, end)
    expect(expired.kind).toBe('timeout')
    expect(displayGate(expired)).toBe(false)
    expect(nextDisplay(expired, shown, end + 1)).toBe(expired)
  }
  expect(nextDisplay(applying, shown, 70_000).kind).toBe('timeout')
})

test('F50-AC45: Given the last page, When translation ends or is unnecessary, Then only a translation attempt adds three seconds and leaving clears the wait', async () => {
  const sleep = Promise.withResolvers<void>()
  const waits: number[] = []
  const gate = createTranslationGate(
    true,
    3000,
    () => 0,
    (ms) => {
      waits.push(ms)
      return sleep.promise
    },
  )
  const excluded = nextDisplay(extracting, { ...current, kind: 'excluded' }, 1)
  expect(displayGate(excluded)).toBe('clear')
  const skipped = nextDisplay(waiting, { ...current, kind: 'excluded' }, 20)
  expect(displayGate(skipped)).toBe('clear')
  gate.set(displayGate(excluded))
  await gate.settled()
  expect(waits).toEqual([])
  gate.set(displayGate(applying))
  gate.set(displayGate(nextDisplay(applying, shown, 40_001)))
  const pending = gate.settled()
  expect(waits).toEqual([3000])
  const left = nextDisplay(applying, { ...current, kind: 'leave' }, 40_002)
  gate.set(displayGate(left))
  await pending
  const failed = nextDisplay(waiting, { ...current, kind: 'failed' }, 20)
  expect(failed).toEqual({ ...current, kind: 'failed' })
  expect(displayGate(failed)).toBe(false)
})
