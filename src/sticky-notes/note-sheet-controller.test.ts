import { beforeEach, expect, test, vi } from 'vitest'
import {
  canKeep,
  createNoteSheet,
  type Sheet,
  type SheetResult,
} from './note-sheet-controller'
import type { ViewerNote } from './viewer-list'

beforeEach(() => vi.useFakeTimers())

const note: ViewerNote = {
  id: 'a',
  page: 3,
  color: 'yellow',
  marked: false,
  note: 'Memo',
  createdAt: 1,
}

function sheetOn(page: number | null = 3, isTaken = false) {
  let text = ''
  let now: Sheet = { kind: 'away' }
  const seen = {
    saving: vi.fn(),
    error: vi.fn(),
    offer: vi.fn(),
    focus: vi.fn((_where: 'memo' | 'button') => {}),
    saved: vi.fn(),
    login: vi.fn(),
  }
  const save = vi.fn(async (..._: unknown[]): Promise<SheetResult> => ({
    kind: 'saved',
    note,
  }))
  const controller = createNoteSheet({
    show(sheet) {
      now = sheet
    },
    showSaving: seen.saving,
    showError: seen.error,
    showOffer: seen.offer,
    memo: {
      get: () => text,
      set(next) {
        text = next
      },
      focus: () => seen.focus('memo'),
    },
    focusButton: () => seen.focus('button'),
    page: () => page,
    isTaken: () => isTaken,
    save,
    saved: seen.saved,
    login: seen.login,
    schedule: (run, delay) => setTimeout(run, delay),
    cancel: (timer) => clearTimeout(timer),
  })
  return {
    ...controller,
    save,
    seen,
    sheet: () => now,
    text: () => text,
    write(next: string) {
      text = next
    },
  }
}

test.each([
  ['', false],
  [' \n\t', false],
  ['a', true],
  ['😀'.repeat(300), true],
  [` ${'😀'.repeat(300)}\n`, true],
  ['😀'.repeat(301), false],
])(
  'F48-AC103: Given the memo %j, When it is written, Then it can be kept: %s',
  (text, kept) => {
    expect(canKeep(text)).toBe(kept)
  },
)

test('F48-AC107, F48-AC108: Given a page in view, When the button is pressed, a memo written and the button pressed again, Then it is stuck on that page, and the sheet is away', async () => {
  const s = sheetOn(3)
  s.press()
  expect(s.sheet()).toEqual({ kind: 'new', page: 3 })
  expect(s.seen.focus).toHaveBeenLastCalledWith('memo')
  s.write('  Ask about it\n')
  await s.press()
  expect(s.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'new', page: 3 },
    'Ask about it',
  )
  expect(s.sheet()).toEqual({ kind: 'away' })
  expect(s.seen.saved).toHaveBeenCalledExactlyOnceWith(note)
  expect(s.seen.focus).toHaveBeenLastCalledWith('button')
  expect(s.seen.saving.mock.calls).toEqual([[true], [false]])
})

test('F48-AC103, F48-AC108: Given an empty sheet, or one that is being kept, When the button is pressed again, Then nothing more is sent, and it stays until the answer', async () => {
  const s = sheetOn()
  s.press()
  await s.press()
  expect(s.save).not.toHaveBeenCalled()
  const answer = Promise.withResolvers<SheetResult>()
  s.save.mockReturnValueOnce(answer.promise)
  s.write('Memo')
  const sent = s.press()
  await s.press()
  s.close()
  expect(s.save).toHaveBeenCalledOnce()
  expect(s.sheet().kind).toBe('new')
  answer.resolve({ kind: 'saved', note })
  await sent
  expect(s.sheet().kind).toBe('away')
})

test.each([
  ['failed', 'error', 'changeError'],
  ['forbidden', 'forbidden', 'forbidden'],
  ['gone', 'gone', 'gone'],
] as const)(
  'F48-AC108, F48-AC117: Given a memo that cannot be kept (%s), When it is sent, Then the sheet stays with what was written and says so, and it can be sent again',
  async (kind, whenNew, whenEdited) => {
    for (const isNew of [true, false]) {
      const s = sheetOn()
      if (isNew) s.press()
      else s.edit(note)
      s.write('Another memo')
      s.save.mockResolvedValueOnce({ kind })
      await s.press()
      expect(s.sheet().kind).toBe(isNew ? 'new' : 'edit')
      expect(s.text()).toBe('Another memo')
      expect(s.seen.error).toHaveBeenLastCalledWith(
        isNew ? whenNew : whenEdited,
      )
      await s.press()
      expect(s.seen.error).toHaveBeenLastCalledWith(null)
      expect(s.seen.saved).toHaveBeenCalledOnce()
    }
  },
)

test('F48-AC16: Given a session that ended, When a memo is sent, Then its reader is led to sign in', async () => {
  const s = sheetOn()
  s.press()
  s.write('Memo')
  s.save.mockResolvedValueOnce({ kind: 'login' })
  await s.press()
  expect(s.seen.login).toHaveBeenCalledOnce()
  expect(s.sheet().kind).toBe('new')
})

test('F48-AC110: Given something was written, When the sheet is given up, Then it can be had back for five seconds, on the page it was for', () => {
  const s = sheetOn(7)
  s.press()
  s.write('A draft')
  s.close()
  expect(s.sheet().kind).toBe('away')
  expect(s.seen.focus).toHaveBeenLastCalledWith('button')
  expect(s.seen.offer).toHaveBeenLastCalledWith(true)
  vi.advanceTimersByTime(4999)
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'new', page: 7 })
  expect(s.text()).toBe('A draft')
  expect(s.seen.offer).toHaveBeenLastCalledWith(false)

  s.close()
  vi.advanceTimersByTime(5000)
  expect(s.seen.offer).toHaveBeenLastCalledWith(false)
  s.undo()
  expect(s.sheet().kind).toBe('away')
})

test('F48-AC110: Given an empty sheet, or one that is away, When it is given up, Then there is nothing to have back', () => {
  const s = sheetOn()
  s.close()
  expect(s.seen.focus).not.toHaveBeenCalled()
  s.press()
  s.write('  \n')
  s.close()
  expect(s.seen.offer).not.toHaveBeenCalledWith(true)
})

test('F48-AC110: Given a draft that was given up, When another note is begun and the draft had back, Then the other one can be had back in turn', () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.close()
  s.press()
  expect(s.text()).toBe('')
  s.write('Another one')
  s.undo()
  expect(s.text()).toBe('A draft')
  s.undo()
  expect(s.text()).toBe('Another one')
})

test('F48-AC110: Given a draft that was given up, When it is wanted back while another note is being kept, Then that one is kept first', async () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.close()
  s.press()
  s.write('Another one')
  const answer = Promise.withResolvers<SheetResult>()
  s.save.mockReturnValueOnce(answer.promise)
  const sent = s.press()
  s.undo()
  expect(s.text()).toBe('Another one')
  answer.resolve({ kind: 'saved', note })
  await sent
  s.undo()
  expect(s.text()).toBe('A draft')
})

test('F48-AC117: Given a note, When it is edited, Then the sheet has its memo, and sends it only where it says something else', async () => {
  const s = sheetOn(5)
  s.edit(note)
  expect(s.sheet()).toEqual({ kind: 'edit', id: 'a', page: 3, was: 'Memo' })
  expect(s.text()).toBe('Memo')
  await s.press()
  expect(s.save).not.toHaveBeenCalled()
  expect(s.sheet().kind).toBe('away')
  s.edit(note)
  s.write('Another memo')
  await s.press()
  expect(s.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'edit', id: 'a', page: 3, was: 'Memo' },
    'Another memo',
  )
})

test('F48-AC117: Given a note that is edited, When it is given up, Then it is as it was, and nothing is offered', () => {
  const s = sheetOn()
  s.edit(note)
  s.write('Another memo')
  s.close()
  expect(s.save).not.toHaveBeenCalled()
  expect(s.seen.offer).not.toHaveBeenCalledWith(true)
})

test('F48-AC110, F48-AC117: Given a new note that is being written, When another one is to be edited, Then that one is on the sheet, and the draft can be had back', () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.edit(note)
  expect(s.sheet().kind).toBe('edit')
  expect(s.text()).toBe('Memo')
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'new', page: 3 })
  expect(s.text()).toBe('A draft')
})

test('F48-AC128: Given another part of the page where one writes, When the button is pressed, Then no sheet comes out', () => {
  const s = sheetOn(3, true)
  s.press()
  expect(s.sheet().kind).toBe('away')
  expect(s.seen.focus).not.toHaveBeenCalled()
})

test('Given a draft that is offered, When the page ends, Then no timer is left', () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.close()
  s.dispose()
  expect(vi.getTimerCount()).toBe(0)
})
