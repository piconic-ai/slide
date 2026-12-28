import { beforeEach, expect, test, vi } from 'vitest'
import {
  canKeep,
  createNoteSheet,
  type LeftMemo,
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

function sheetOn(
  page: number | null = 3,
  isTaken: (page: number | null) => boolean = () => false,
) {
  let text = ''
  let now: Sheet = { kind: 'away' }
  const seen = {
    kinds: [] as Sheet['kind'][],
    saving: vi.fn(),
    error: vi.fn(),
    offer: vi.fn(),
    focus: vi.fn((_where: 'memo' | 'button') => {}),
    saved: vi.fn(),
    found: vi.fn(),
    gone: vi.fn(),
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
    focusButton: () => seen.focus('button'),
    page: () => page,
    isTaken: (at) => isTaken(at),
    save,
    saved: seen.saved,
    found: seen.found,
    gone: seen.gone,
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
  ['forbidden', 'forbidden', 'changeForbidden'],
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
      // One that is gone can still be stuck, as a new one.
      expect(s.sheet()).toEqual(
        isNew || kind === 'gone'
          ? { kind: 'new', page: 3 }
          : { kind: 'edit', id: 'a', page: 3, was: 'Memo' },
      )
      expect(s.seen.gone.mock.calls).toEqual(
        kind === 'gone' && !isNew ? [['a']] : [],
      )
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

test('F48-AC140: Given a page that has got a note meanwhile, When a new memo is to be kept there, Then both are on the sheet to be seen, which says why, and are kept in that note', async () => {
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

test('F48-AC119: Given a note on the sheet, or given up there, When it is deleted, Then the sheet is away and nothing of it can be had back, unlike another one', () => {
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

test('F48-AC123: Given a sheet that came out before the slides told their page, When that has a note, Then one writes on it, but not where something was written already', () => {
  for (const [written, isTakenOver] of [
    ['', true],
    ['Memo', false],
  ] as const) {
    const s = sheetOn(null, (at) => {
      if (at === 1) s.edit({ ...note, page: 1 })
      return at === 1
    })
    s.press()
    s.write(written)
    s.place(1)
    expect(s.sheet()).toEqual(
      isTakenOver
        ? { kind: 'edit', id: 'a', page: 1, was: 'Memo' }
        : { kind: 'new', page: 1 },
    )
  }
})

test('F48-AC108: Given slides that have not told their page, When they tell it, Then the sheet is for that one, and stays so as the page turns', async () => {
  const s = sheetOn(null)
  s.place(1)
  s.press()
  expect(s.sheet()).toEqual({ kind: 'new', page: null })
  s.write('Memo')
  s.place(null)
  s.place(1)
  s.place(2)
  await s.press()
  expect(s.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'new', page: 1 },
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
  expect(s.sheet()).toEqual({ kind: 'new', page: 3 })
  expect(s.text()).toBe('A draft')
})

test('F48-AC139: Given another part of the page where one writes, When the button is pressed, Then no sheet comes out', () => {
  const s = sheetOn(3, () => true)
  s.press()
  expect(s.sheet().kind).toBe('away')
  expect(s.seen.focus).not.toHaveBeenCalled()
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
    s.resume({ kind: 'new', page: 3 }, 'A draft')
    expect(s.text()).toBe(shown)
    expect(s.sheet()).toEqual({
      kind: 'new',
      page: isOut && shown === 'Anew' ? 8 : 3,
    })
  }
})

const LEFT = { kind: 'new', page: 9 } as const
const ofCard = (
  why: LeftMemo['why'],
  sheet: LeftMemo['sheet'] = LEFT,
): LeftMemo => ({ sheet, text: 'Of the card', why })

test('F48-AC141: Given what the card of the last page could not keep, When it goes on the sheet, Then the sheet says why, and what was on it can be had back', () => {
  const s = sheetOn()
  s.takeOver(ofCard('changeError'))
  expect([s.sheet(), s.text()]).toEqual([LEFT, 'Of the card'])
  expect(s.seen.focus).toHaveBeenLastCalledWith('memo')
  expect(s.seen.offer).not.toHaveBeenCalled()

  const other = sheetOn()
  other.press()
  other.write('A draft')
  other.takeOver(ofCard('tooLong'))
  expect(other.text()).toBe('Of the card')
  other.undo()
  expect(other.text()).toBe('A draft')

  const edit = { kind: 'edit', id: 'a', page: 9, was: 'Memo' } as const
  for (const [sheet, why, says] of [
    [LEFT, 'changeError', 'error'],
    [LEFT, 'changeForbidden', 'forbidden'],
    [LEFT, 'gone', 'gone'],
    [edit, 'changeError', 'changeError'],
    [edit, 'changeForbidden', 'changeForbidden'],
    [edit, 'tooLong', 'tooLong'],
  ] as const) {
    s.takeOver(ofCard(why, sheet))
    expect(s.seen.error).toHaveBeenLastCalledWith(says)
  }
})

test('F48-AC141: Given a sheet whose reader has to sign in, When the card has something for it, Then what is on the sheet stays there for afterwards', async () => {
  const s = sheetOn()
  const answer = Promise.withResolvers<SheetResult>()
  s.save.mockReturnValueOnce(answer.promise)
  s.press()
  s.write('Memo')
  const sending = s.press()
  s.takeOver(ofCard('changeError'))
  answer.resolve({ kind: 'login' })
  await sending
  expect(s.seen.login).toHaveBeenCalledOnce()
  expect(s.text()).toBe('Memo')
})

test('F48-AC141: Given a sheet that is being kept, When the card has something for it, Then that comes out once the sheet is kept, and not after its reader has left', async () => {
  for (const isGone of [false, true]) {
    const s = sheetOn()
    const answer = Promise.withResolvers<SheetResult>()
    s.save.mockReturnValueOnce(answer.promise)
    s.press()
    s.write('Memo')
    const sending = s.press()
    s.takeOver(ofCard('changeError'))
    expect(s.text()).toBe('Memo')
    if (isGone) s.clear()
    answer.resolve({ kind: 'saved', note })
    await sending
    expect(s.seen.saved).toHaveBeenCalledTimes(isGone ? 0 : 1)
    expect(s.sheet()).toEqual(isGone ? { kind: 'away' } : LEFT)
    expect(s.text()).toBe(isGone ? '' : 'Of the card')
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
