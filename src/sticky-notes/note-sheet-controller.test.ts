import { beforeEach, expect, test, vi } from 'vitest'
import {
  canKeep,
  createNoteSheet,
  type Sheet,
  type SheetResult,
} from './note-sheet-controller'
import { createStickyNoteSchema } from './note'
import type { ViewerNote } from './viewer-list'

beforeEach(() => vi.useFakeTimers())

const note: ViewerNote = {
  id: 'a',
  page: 3,
  marked: false,
  note: 'Memo',
  createdAt: 1,
}

function sheetOn(page: number | null = 3) {
  let text = ''
  let sheets = 0
  let now: Sheet = { kind: 'away' }
  const seen = {
    kinds: [] as Sheet['kind'][],
    saving: vi.fn(),
    error: vi.fn(),
    offer: vi.fn(),
    focus: vi.fn((_where: 'memo' | 'elsewhere') => {}),
    saved: vi.fn(),
    found: vi.fn(),
    gone: vi.fn(),
    restore: vi.fn(),
    login: vi.fn(),
  }
  const save = vi.fn(async (..._: unknown[]): Promise<SheetResult> => ({
    kind: 'saved',
    note,
  }))
  const controller = createNoteSheet({
    show(sheet) {
      now = sheet
      seen.kinds.push(sheet.kind)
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
    leave: () => seen.focus('elsewhere'),
    page: () => page,
    newId: () => `sheet ${++sheets}`,
    save,
    saved: seen.saved,
    found: seen.found,
    gone: seen.gone,
    restore: seen.restore,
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
  'F48-AC103: Given the memo %j, When it is written, Then it can be kept: %s, and the service takes what can',
  (text, kept) => {
    expect(canKeep(text)).toBe(kept)
    if (!kept) return
    const sent = { note: text.trim(), page: 3 }
    expect(createStickyNoteSchema.safeParse(sent).success).toBe(true)
  },
)

test('F48-AC107, F48-AC108: Given a page in view, When the button is pressed, a memo written and the button pressed again, Then it is stuck on that page, and the sheet is away', async () => {
  const s = sheetOn(3)
  s.press()
  expect(s.sheet()).toEqual({ kind: 'new', page: 3, id: 'sheet 1' })
  expect(s.seen.focus).toHaveBeenLastCalledWith('memo')
  s.write('  Ask about it\n')
  await s.press()
  expect(s.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'new', page: 3, id: 'sheet 1' },
    'Ask about it',
  )
  expect(s.sheet()).toEqual({ kind: 'away' })
  expect(s.seen.saved).toHaveBeenCalledExactlyOnceWith(note, true)
  expect(s.seen.focus).toHaveBeenLastCalledWith('elsewhere')
  expect(s.seen.saving.mock.calls).toEqual([[true], [false]])
})

test('F48-AC152: Given the key for a note, When it is pressed, and pressed again while one writes, Then the sheet comes out, and one goes on in it, with nothing sent', () => {
  const s = sheetOn(3)
  s.bring()
  expect(s.sheet()).toEqual({ kind: 'new', page: 3, id: 'sheet 1' })
  s.write('Memo')
  s.seen.focus.mockClear()
  s.bring()
  expect(s.seen.focus.mock.calls).toEqual([['memo']])
  expect(s.text()).toBe('Memo')
  expect(s.save).not.toHaveBeenCalled()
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
  ['forbidden', 'forbidden', 'changeForbidden'],
  ['full', 'full', 'full'],
  ['gone', 'gone', 'gone'],
] as const)(
  'F48-AC101, F48-AC108, F48-AC117: Given a memo that cannot be kept (%s), When it is sent, Then the sheet stays with what was written and says so, and it can be sent again',
  async (kind, whenNew, whenEdited) => {
    for (const isNew of [true, false]) {
      // What was never there cannot be gone.
      if (isNew && kind === 'gone') continue
      const s = sheetOn()
      if (isNew) s.press()
      else s.edit(note)
      s.write('Another memo')
      s.save.mockResolvedValueOnce({ kind })
      await s.press()
      // One that is gone can still be stuck, as a new one.
      expect(s.sheet()).toEqual(
        // Sent again, it is the same note, and never a second one (F48-AC144).
        isNew || kind === 'gone'
          ? { kind: 'new', page: 3, id: 'sheet 1' }
          : { kind: 'edit', id: 'a', page: 3, was: 'Memo' },
      )
      expect(s.seen.gone.mock.calls).toEqual(kind === 'gone' ? [['a']] : [])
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

test('F48-AC101: Given a page, When one note after the other is stuck there, Then each is one of its own', async () => {
  const s = sheetOn()
  for (const memo of ['One', 'Another']) {
    s.press()
    expect(s.text()).toBe('')
    s.write(memo)
    await s.press()
  }
  expect(s.save.mock.calls).toEqual([
    [{ kind: 'new', page: 3, id: 'sheet 1' }, 'One'],
    [{ kind: 'new', page: 3, id: 'sheet 2' }, 'Another'],
  ])
})

test('F48-AC144: Given a memo that is there already, and says something else by now, When one is to be kept over it, Then both are on the sheet to be seen, which says why, and are kept in that note', async () => {
  const s = sheetOn()
  s.press()
  s.write('Another ')
  s.save.mockResolvedValueOnce({ kind: 'there', note })
  await s.press()
  expect(s.sheet()).toEqual({ kind: 'edit', id: 'a', page: 3, was: 'Memo' })
  expect(s.text()).toBe('Memo\nAnother')
  expect(s.seen.saved).not.toHaveBeenCalled()
  expect(s.seen.error).toHaveBeenLastCalledWith('there')
  expect(s.seen.found).toHaveBeenCalledExactlyOnceWith(note)
  await s.press()
  expect(s.seen.error).toHaveBeenLastCalledWith(null)
  expect(s.save).toHaveBeenLastCalledWith(
    { kind: 'edit', id: 'a', page: 3, was: 'Memo' },
    'Memo\nAnother',
  )
})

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
  expect(s.seen.focus).toHaveBeenLastCalledWith('elsewhere')
  expect(s.seen.offer).toHaveBeenLastCalledWith(true)
  vi.advanceTimersByTime(4999)
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'new', page: 7, id: 'sheet 1' })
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
  expect(s.seen.saved).toHaveBeenLastCalledWith(note, false)
})

test('F48-AC117, F48-AC138: Given a note that is edited, When it is given up, Then nothing is sent, and what was changed can be had back, where anything was', () => {
  const s = sheetOn()
  s.edit(note)
  s.close()
  expect(s.seen.offer).not.toHaveBeenCalledWith(true)
  s.edit(note)
  s.write('Another memo')
  s.close()
  expect(s.save).not.toHaveBeenCalled()
  expect(s.seen.offer).toHaveBeenLastCalledWith(true)
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'edit', id: 'a', page: 3, was: 'Memo' })
  expect(s.text()).toBe('Another memo')
})

test('F48-AC138: Given an edit that was given up, When its note is edited anew and kept, Then the older one is offered no more, and one of another note still is', async () => {
  const s = sheetOn()
  const other = { ...note, id: 'b' }
  for (const [edited, isOffered] of [
    [note, false],
    [other, true],
  ] as const) {
    s.edit(note)
    s.write('Given up')
    s.close()
    s.edit(edited)
    s.write('Kept')
    s.save.mockResolvedValueOnce({ kind: 'saved', note: edited })
    await s.press()
    s.undo()
    expect(s.sheet().kind).toBe(isOffered ? 'edit' : 'away')
    s.close()
  }
})

test('F48-AC138: Given a note that is edited, When it is to be edited once more, Then what was changed stays, and one goes on', () => {
  const s = sheetOn()
  s.edit(note)
  s.write('Another memo')
  s.edit(note)
  expect(s.text()).toBe('Another memo')
  expect(s.seen.focus).toHaveBeenLastCalledWith('memo')
  // Another one takes the sheet, which stays out, and the first can be had back.
  s.edit({ ...note, id: 'b', note: 'Other' })
  expect(s.text()).toBe('Other')
  s.undo()
  expect(s.text()).toBe('Another memo')
  expect(s.seen.kinds).toEqual(['edit', 'edit', 'edit'])
})

test('F48-AC156: Given a note on the sheet, or given up there, When it is deleted, Then the sheet is away and nothing of it can be had back, unlike another one', () => {
  const s = sheetOn()
  s.edit(note)
  s.write('Another memo')
  s.drop((id) => id === 'b')
  expect(s.sheet().kind).toBe('edit')
  s.drop((id) => id === 'a')
  expect(s.sheet().kind).toBe('away')
  expect(s.seen.offer).not.toHaveBeenCalledWith(true)
  s.edit(note)
  s.write('Another memo')
  s.close()
  s.press()
  s.write('A draft')
  s.drop((id) => id === 'a')
  expect(s.seen.offer).toHaveBeenLastCalledWith(false)
  s.undo()
  expect(s.text()).toBe('A draft')
})

test('F48-AC108, F48-AC156: Given a new note whose answer was lost, which is among the notes and is deleted there, When one writes on and sends the sheet, Then it is a note of its own, and so is what was given up', async () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.close()
  s.press()
  s.write('Memo')
  s.save.mockResolvedValueOnce({ kind: 'failed' })
  await s.press()
  s.drop((id) => ['sheet 1', 'sheet 2'].includes(id))
  expect(s.text()).toBe('Memo')
  s.write('Memo and more')
  await s.press()
  expect(s.save).toHaveBeenLastCalledWith(
    { kind: 'new', page: 3, id: 'sheet 4' },
    'Memo and more',
  )
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'new', page: 3, id: 'sheet 3' })
  expect(s.text()).toBe('A draft')
})

test('F48-AC108, F48-AC156: Given a note that is being sent, When it is deleted among the others meanwhile, Then a new one, whose first answer was lost, is had back at once, and one that is changed goes', async () => {
  for (const isNew of [true, false]) {
    const s = sheetOn()
    if (isNew) s.press()
    else s.edit(note)
    s.write('Another memo')
    s.save.mockResolvedValueOnce({ kind: 'failed' })
    await s.press()
    const answer = Promise.withResolvers<SheetResult>()
    s.save.mockReturnValueOnce(answer.promise)
    const sent = s.press()
    const id = isNew ? 'sheet 1' : 'a'
    s.drop((it) => it === id)
    expect(s.seen.restore.mock.calls).toEqual(isNew ? [[id]] : [])
    answer.resolve({ kind: 'saved', note })
    await sent
    expect(s.sheet().kind).toBe('away')
    expect(s.save).toHaveBeenCalledTimes(2)
  }
})

test('F48-AC108: Given slides that have not told their page, When they tell it, Then the sheet is for that one, and stays so as the page turns', async () => {
  const s = sheetOn(null)
  s.place(1)
  s.press()
  expect(s.sheet()).toEqual({ kind: 'new', page: null, id: 'sheet 1' })
  s.write('Memo')
  s.place(null)
  s.place(1)
  s.place(2)
  await s.press()
  expect(s.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'new', page: 1, id: 'sheet 1' },
    'Memo',
  )
})

test('F48-AC110, F48-AC117: Given a new note that is being written, When another one is to be edited, Then that one is on the sheet, and the draft can be had back', () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.edit(note)
  expect(s.sheet().kind).toBe('edit')
  expect(s.text()).toBe('Memo')
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'new', page: 3, id: 'sheet 1' })
  expect(s.text()).toBe('A draft')
})

test('F48-AC111: Given a page that was left with a draft, When it is open again, Then that is on the sheet, unless something was written on it by now', async () => {
  for (const [isOut, written, shown] of [
    [false, '', 'A draft'],
    // Back from signing in, the sheet is out for it.
    [true, ' ', 'A draft'],
    [true, 'Anew', 'Anew'],
  ] as const) {
    const s = sheetOn(8)
    if (isOut) s.press()
    s.write(written)
    s.resume({ kind: 'new', page: 3, id: 'left' }, 'A draft')
    expect(s.text()).toBe(shown)
    expect(s.sheet()).toEqual(
      isOut && shown === 'Anew'
        ? { kind: 'new', page: 8, id: 'sheet 1' }
        : { kind: 'new', page: 3, id: 'left' },
    )
  }
})

test('F48-AC111: Given a reader who wrote something and gave up something else, When they are gone, Then neither is there for whoever comes next', () => {
  const s = sheetOn()
  s.press()
  s.write('Given up')
  s.close()
  s.press()
  s.write('A draft')
  s.clear()
  expect(s.sheet()).toEqual({ kind: 'away' })
  expect(s.text()).toBe('')
  expect(s.seen.offer).toHaveBeenLastCalledWith(false)
  s.undo()
  expect(s.sheet()).toEqual({ kind: 'away' })
  expect(vi.getTimerCount()).toBe(0)
  // Nothing comes out where none was.
  const kinds = s.seen.kinds.length
  s.clear()
  expect(s.seen.kinds).toHaveLength(kinds)
})

test('F48-AC111: Given a memo that is on its way, When its reader is gone before the answer, Then no answer brings anything of it back', async () => {
  for (const kind of ['there', 'gone', 'login', 'failed', 'saved'] as const) {
    const s = sheetOn()
    const answer = Promise.withResolvers<SheetResult>()
    s.save.mockReturnValueOnce(answer.promise)
    s.press()
    s.write('A draft')
    const sending = s.press()
    s.clear()
    answer.resolve({ kind, note } as SheetResult)
    await sending
    expect(s.sheet()).toEqual({ kind: 'away' })
    expect(s.text()).toBe('')
    expect(s.seen.saving).toHaveBeenLastCalledWith(false)
    for (const told of [s.seen.login, s.seen.saved, s.seen.gone])
      expect(told).not.toHaveBeenCalled()
  }
})

test('Given a draft that is offered, When the page ends, Then no timer is left', () => {
  const s = sheetOn()
  s.press()
  s.write('A draft')
  s.close()
  s.dispose()
  expect(vi.getTimerCount()).toBe(0)
})
