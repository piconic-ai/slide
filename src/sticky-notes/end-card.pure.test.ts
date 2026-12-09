import { expect, test } from 'vitest'
import { cardPhase, freshCard, nextSave, cardSaveEvent } from './end-card'

test.each([
  [1, null, false, false, 'hide'],
  [1, 2, false, false, 'hide'],
  [2, 2, true, false, 'hide'],
  [2, 2, false, true, 'keep'],
  [1, 1, false, false, 'arm'],
] as const)(
  'F48-AC22/33/38: Given page %s of %s, dismissed=%s and open=%s, when reported, then %s',
  (page, total, dismissed, open, wanted) => {
    expect(cardPhase(page, total, dismissed, open)).toBe(wanted)
  },
)

test('F48-AC36: Given a fresh card, when a color and then a character are entered, then only the character creates a note at the last page', () => {
  const state = freshCard(5)
  state.draft.color = 'red'
  expect(nextSave(state)).toEqual({ kind: 'none' })
  state.draft.note = 'a'
  expect(nextSave(state)).toEqual({
    kind: 'create',
    body: { note: 'a', color: 'red', page: 5 },
  })
})
test('F48-AC36: Given a create in flight, when the reader clears the memo, then completion allows one patch of the same note', () => {
  const state = freshCard(3)
  state.draft.note = 'first'
  let step = cardSaveEvent(state, { kind: 'flush' })
  expect(step.action.kind).toBe('create')
  step = cardSaveEvent(step.state, {
    kind: 'edit',
    draft: { color: 'yellow', note: '' },
  })
  expect(cardSaveEvent(step.state, { kind: 'flush' }).action.kind).toBe('wait')
  step = cardSaveEvent(step.state, {
    kind: 'saved',
    value: { id: 'one', color: 'yellow', note: 'first' },
  })
  expect(step.action).toEqual({ kind: 'update', id: 'one', body: { note: '' } })
  step = cardSaveEvent(step.state, { kind: 'gone' })
  expect(cardSaveEvent(step.state, { kind: 'flush' }).action.kind).toBe('none')
  step = cardSaveEvent(step.state, {
    kind: 'edit',
    draft: { color: 'red', note: 'new note' },
  })
  expect(cardSaveEvent(step.state, { kind: 'flush' }).action.kind).toBe(
    'create',
  )
})
test('F48-AC36: Given a memo in supplementary characters, when it crosses 300 code points, then saving is refused', () => {
  const state = freshCard(1)
  state.draft.note = '🌸'.repeat(300)
  expect(nextSave(state).kind).toBe('create')
  state.draft.note += 'a'
  expect(nextSave(state)).toEqual({ kind: 'error' })
})

test('F48-AC61: Given a saved memo longer than the limit, when it is left as it is, then it is not refused and only its color can change', () => {
  const state = freshCard(2, {
    note: 'あ'.repeat(301),
    color: 'red',
    id: 'one',
  })
  expect(nextSave(state)).toEqual({ kind: 'none' })
  state.draft.color = 'green'
  expect(nextSave(state)).toEqual({
    kind: 'update',
    id: 'one',
    body: { color: 'green' },
  })
  state.draft.note += 'い'
  expect(nextSave(state)).toEqual({ kind: 'error' })
  state.draft.note = 'あ'.repeat(300)
  expect(nextSave(state).kind).toBe('update')
})

test('F48-AC36: Given a saved note, when its color changes, then only the color is patched and a failed request keeps the draft', () => {
  const state = freshCard(2)
  state.saved = { note: 'memo', color: 'red', id: 'one' }
  state.draft = { note: 'memo', color: 'navy' }
  const write = cardSaveEvent(state, { kind: 'flush' })
  expect(write.action).toEqual({
    kind: 'update',
    id: 'one',
    body: { color: 'navy' },
  })
  const retry = cardSaveEvent(write.state, { kind: 'failed' })
  expect(cardSaveEvent(retry.state, { kind: 'flush' }).action).toEqual(
    write.action,
  )
})

test('Given an existing note, when opened and then edited, then only the changed field needs a PATCH', () => {
  const saved = { id: 'existing', note: 'original', color: 'green' } as const
  const state = freshCard(3, saved)
  expect(state.draft).toEqual({ note: 'original', color: 'green' })
  expect(nextSave(state)).toEqual({ kind: 'none' })
  expect(nextSave({ ...state, draft: { ...state.draft, note: '' } })).toEqual({
    kind: 'update',
    id: 'existing',
    body: { note: '' },
  })
})
