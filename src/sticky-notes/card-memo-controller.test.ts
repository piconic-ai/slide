import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createCardMemo } from './card-memo-controller'
import type { OpenSheet, SheetResult } from './note-sheet-controller'
import type { ViewerNote } from './viewer-list'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const noteOf = (note: string, id = 'a'): ViewerNote => ({
  id,
  page: 9,
  marked: false,
  note,
  createdAt: 1,
})

const idOf = (sheet: OpenSheet) => (sheet.kind === 'edit' ? sheet.id : 'new')

/**
 * The card open on page nine, over a service that keeps what it is sent, but for a memo
 * that another tab has written.
 */
function card(there?: ViewerNote) {
  let text = ''
  const removed = new Set<string>()
  /** The notes beside the slides. */
  const beside = new Map(there && [[there.id, there]])
  const save = vi.fn(
    async (sheet: OpenSheet, note: string): Promise<SheetResult> => {
      const now = sheet.kind === 'edit' ? beside.get(sheet.id) : undefined
      return now && sheet.kind === 'edit' && now.note !== sheet.was
        ? { kind: 'there', note: now }
        : { kind: 'saved', note: noteOf(note, idOf(sheet)) }
    },
  )
  const deps = {
    memo: {
      get: () => text,
      set: vi.fn((next: string) => {
        text = next
      }),
    },
    there: vi.fn((page: number | null) =>
      [...beside.values()].find(
        (note) => note.page === page && !removed.has(note.id),
      ),
    ),
    now: (id: string) => beside.get(id),
    save,
    remove: vi.fn(async (_note: ViewerNote): Promise<SheetResult> => ({
      kind: 'gone',
    })),
    saved: vi.fn((note: ViewerNote) => void beside.set(note.id, note)),
    found: vi.fn((note: ViewerNote) => void beside.set(note.id, note)),
    gone: vi.fn(),
    left: vi.fn(),
    login: vi.fn(),
    say: vi.fn(),
    schedule: (run: () => void, delay: number) => setTimeout(run, delay),
    cancel: (timer: ReturnType<typeof setTimeout> | undefined) =>
      clearTimeout(timer),
  }
  const memo = createCardMemo(deps)
  memo.open(9)
  const sent = () => save.mock.calls.map(([sheet, note]) => [idOf(sheet), note])
  return {
    ...memo,
    deps,
    sent,
    text: () => text,
    says: () => deps.say.mock.lastCall?.[0],
    write(next: string) {
      text = next
      memo.written()
    },
    /** A note is deleted beside the slides, or that is taken back. */
    beside(id: string, isGone: boolean) {
      if (isGone) removed.add(id)
      else removed.delete(id)
      memo.follow((one) => removed.has(one))
    },
    /** The notes are read again after another tab wrote on one, or deleted it. */
    elsewhere(id: string, note: string | null, page = 9) {
      if (note === null) beside.delete(id)
      else beside.set(id, { ...noteOf(note, id), page })
      memo.follow((one) => removed.has(one))
    },
  }
}

test('F48-AC124: Given an empty card, When one writes, pauses and writes on, Then one note is stuck to the page and written on, and each time it says so', async () => {
  const c = card()
  c.write('F')
  c.write('First')
  await vi.advanceTimersByTimeAsync(699)
  expect(c.deps.save).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(c.deps.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'new', page: 9 },
    'First',
  )
  expect(c.deps.saved).toHaveBeenCalledExactlyOnceWith(noteOf('First', 'new'))
  expect(c.says()).toBe('savedShort')
  c.write('First, and more')
  expect(c.says()).toBeNull()
  // Where the card is left it is kept without a pause.
  await c.keep()
  expect(c.deps.save).toHaveBeenLastCalledWith(
    { kind: 'edit', id: 'new', page: 9, was: 'First' },
    'First, and more',
  )
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.deps.save).toHaveBeenCalledTimes(2)
})

test('F48-AC124: Given a memo that is on its way, When one writes on, Then that waits for the answer and goes to the same note, and the card says nothing before all is kept', async () => {
  const c = card()
  const first = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(first.promise)
  c.write('First')
  await vi.advanceTimersByTimeAsync(700)
  c.write('First, and')
  await vi.advanceTimersByTimeAsync(700)
  c.write('First, and more ')
  void c.keep()
  expect(c.sent()).toEqual([['new', 'First']])
  first.resolve({ kind: 'saved', note: noteOf('First', 'one') })
  await vi.advanceTimersByTimeAsync(0)
  expect(c.sent()).toEqual([
    ['new', 'First'],
    ['one', 'First, and more'],
  ])
  expect(c.deps.say.mock.calls.filter(([what]) => what)).toEqual([
    ['savedShort'],
  ])
})

test('F48-AC124: Given a memo that is kept, When it is emptied, Then its note is gone, and what is written next is a new one', async () => {
  const c = card(noteOf('Memo'))
  expect(c.text()).toBe('Memo')
  c.write('  ')
  await c.keep()
  expect(c.deps.remove).toHaveBeenCalledExactlyOnceWith(noteOf('Memo'))
  expect(c.deps.gone).toHaveBeenCalledExactlyOnceWith('a')
  expect(c.deps.save).not.toHaveBeenCalled()
  expect(c.says()).toBe('savedShort')
  c.write('Other')
  await c.keep()
  expect(c.sent()).toEqual([['new', 'Other']])
})

test('F48-AC124: Given a memo that is emptied to be written anew, When one thinks about it for a while, Then it is still the same note', async () => {
  const c = card(noteOf('Memo'))
  c.write('')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(c.deps.remove).not.toHaveBeenCalled()
  c.write('Anew')
  await vi.advanceTimersByTimeAsync(700)
  expect(c.sent()).toEqual([['a', 'Anew']])
})

test('F48-AC124: Given a memo that is on its way, When it is emptied before the answer, Then its note is there until one leaves the card', async () => {
  const c = card(noteOf('Memo'))
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  c.write('Memo, and')
  await vi.advanceTimersByTimeAsync(700)
  c.write('')
  answer.resolve({ kind: 'saved', note: noteOf('Memo, and') })
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.deps.remove).not.toHaveBeenCalled()
  expect(c.says()).toBeNull()
  await c.keep()
  expect(c.deps.remove).toHaveBeenCalledExactlyOnceWith(noteOf('Memo, and'))
})

test('F48-AC140: Given a memo that another tab has written on, When the card is left with none, Then that one is on the card, before what was written meanwhile, and its note stays', async () => {
  const c = card(noteOf('Memo'))
  /** The service has another memo by now. */
  const refuse = (note: string) => {
    c.write('')
    c.elsewhere('a', note)
    const answer = Promise.withResolvers<SheetResult>()
    c.deps.remove.mockReturnValueOnce(answer.promise)
    const left = c.keep()
    return () => {
      answer.resolve({ kind: 'there', note: noteOf(note) })
      return left
    }
  }
  await refuse('Of another tab')()
  expect(c.text()).toBe('Of another tab')
  // The notes beside the slides may not know of it.
  expect(c.deps.found).toHaveBeenCalledExactlyOnceWith(noteOf('Of another tab'))
  expect(c.sent()).toEqual([])
  const answer = refuse('Once more')
  c.write('And here')
  await answer()
  expect(c.sent()).toEqual([['a', 'Once more\nAnd here']])
  expect(c.deps.gone).not.toHaveBeenCalled()
})

test('F48-AC124: Given a memo that cannot be emptied, When one leaves it so, Then the card says so once, and its note is still the one that is written on', async () => {
  const c = card(noteOf('Memo'))
  c.deps.remove.mockResolvedValueOnce({ kind: 'failed' })
  c.write('')
  await c.keep()
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.deps.remove).toHaveBeenCalledOnce()
  expect(c.says()).toBe('changeError')
  c.write('Memo, after all')
  await c.keep()
  expect(c.sent()).toEqual([['a', 'Memo, after all']])
})

test('F48-AC124: Given a memo that is being emptied, When the card is out over another page and the deletion fails, Then what is written there goes to its own note', async () => {
  const c = card(noteOf('Memo'))
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.remove.mockReturnValueOnce(answer.promise)
  c.write('')
  const emptied = c.keep()
  c.deps.there.mockReturnValueOnce(undefined)
  c.open(10)
  answer.resolve({ kind: 'failed' })
  await emptied
  c.write('Of ten')
  await c.keep()
  expect(c.deps.save).toHaveBeenCalledExactlyOnceWith(
    { kind: 'new', page: 10 },
    'Of ten',
  )
})

test('F48-AC103: Given 301 characters, When one pauses, Then nothing is sent and the card says why, until it fits', async () => {
  const c = card()
  c.write('😀'.repeat(301))
  await vi.advanceTimersByTimeAsync(700)
  expect(c.deps.save).not.toHaveBeenCalled()
  expect(c.says()).toBe('tooLong')
  c.write('😀'.repeat(300))
  await vi.advanceTimersByTimeAsync(700)
  expect(c.says()).toBe('savedShort')
})

test.each([
  ['failed', 'changeError', 'a'],
  ['forbidden', 'changeForbidden', 'a'],
  // Another device has deleted it: the memo is there, and goes to a new note.
  ['gone', 'gone', 'new'],
] as const)(
  'F48-AC124: Given a service that answers %s, When the memo is sent, Then the card says so, and sends it again only once one writes on',
  async (kind, says, next) => {
    const c = card(noteOf('Memo'))
    c.deps.save.mockResolvedValueOnce({ kind })
    c.write('Changed')
    await vi.advanceTimersByTimeAsync(5000)
    expect(c.sent()).toEqual([['a', 'Changed']])
    expect(c.says()).toBe(says)
    expect(c.text()).toBe('Changed')
    // The notes beside the slides do not know it yet.
    expect(c.deps.gone.mock.calls).toEqual(kind === 'gone' ? [['a']] : [])
    c.write('Changed!')
    await vi.advanceTimersByTimeAsync(700)
    expect(c.sent().at(-1)).toEqual([next, 'Changed!'])
  },
)

test('F48-AC124: Given a memo whose note was deleted on another device, When its reader leaves the card without writing on, Then no note is made of it again', async () => {
  const c = card(noteOf('Memo'))
  c.deps.save.mockResolvedValueOnce({ kind: 'gone' })
  c.write('Changed')
  await vi.advanceTimersByTimeAsync(700)
  expect(c.says()).toBe('gone')
  await c.keep()
  await c.close()
  expect(c.sent()).toEqual([['a', 'Changed']])
  // Out again, the card is an empty one like any other.
  c.deps.there.mockReturnValue(undefined)
  c.open(9)
  c.write('Changed')
  await c.keep()
  expect(c.sent().at(-1)).toEqual(['new', 'Changed'])
})

test('F48-AC124: Given the card with a note, When that is written on or deleted in another tab, Then the card has what is there by now', async () => {
  const c = card(noteOf('Memo'))
  c.elsewhere('other', 'Of another page', 3)
  expect(c.text()).toBe('Memo')
  c.elsewhere('a', 'Of another tab')
  expect(c.text()).toBe('Of another tab')
  c.write('Of another tab, and here')
  await c.keep()
  expect(c.sent()).toEqual([['a', 'Of another tab, and here']])
  c.elsewhere('a', null)
  expect(c.text()).toBe('')
  await c.close()
  expect(c.deps.remove).not.toHaveBeenCalled()
})

test('F48-AC124: Given the card with a note, When another tab deletes that and sticks a new one to the page, Then the card has the new one', async () => {
  const c = card(noteOf('Memo'))
  c.elsewhere('b', 'New')
  expect(c.text()).toBe('Memo')
  c.elsewhere('a', null)
  expect(c.text()).toBe('New')
  c.write('New, and more')
  await c.keep()
  expect(c.sent()).toEqual([['b', 'New, and more']])
})

test('F48-AC119: Given a note that was deleted beside the slides and had back, When another tab deletes it, Then it does not come back however often the notes are read', async () => {
  const c = card(noteOf('Memo'))
  c.beside('a', true)
  c.beside('a', false)
  expect(c.text()).toBe('Memo')
  for (let n = 0; n < 3; n++) {
    c.elsewhere('a', null)
    expect(c.text()).toBe('')
  }
  await c.close()
  expect(c.deps.save).not.toHaveBeenCalled()
})

test('F48-AC119, F48-AC140: Given a note that was deleted beside the slides, When another tab writes on it before it is had back, Then the card has it as it is there, and after that what was written here and not kept', async () => {
  const kept = card(noteOf('Memo'))
  const changed = card(noteOf('Memo'))
  changed.write('Memo, changed')
  for (const c of [kept, changed]) {
    c.beside('a', true)
    c.elsewhere('a', 'Of another tab')
    expect(c.text()).toBe('')
    c.beside('a', false)
    await c.keep()
  }
  expect(kept.text()).toBe('Of another tab')
  expect(kept.deps.save).not.toHaveBeenCalled()
  expect(changed.text()).toBe('Of another tab\nMemo, changed')
  expect(changed.sent()).toEqual([
    ['a', 'Memo, changed'],
    ['a', 'Of another tab\nMemo, changed'],
  ])
})

test('F48-AC119: Given a memo that was emptied, When its note is deleted beside the slides before that is kept, and had back, Then the card has it as it was', async () => {
  const c = card(noteOf('Memo'))
  c.write('')
  c.beside('a', true)
  c.beside('a', false)
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.text()).toBe('Memo')
  expect(c.deps.remove).not.toHaveBeenCalled()
})

test('F48-AC140: Given a new memo whose answer was lost, When its note was deleted elsewhere before one writes on, Then the card says so, and makes a new one with the next letter', async () => {
  const c = card()
  c.deps.save.mockResolvedValueOnce({ kind: 'gone' })
  c.write('Memo')
  await c.keep()
  expect(c.says()).toBe('gone')
  expect(c.deps.gone).not.toHaveBeenCalled()
  c.write('Memo!')
  await c.keep()
  expect(c.sent().at(-1)).toEqual(['new', 'Memo!'])
})

test('F48-AC140: Given a memo that does not fit, When another tab writes on its note, and that is deleted beside the slides and had back, Then all that was written is still on the card, and goes with the other once it fits', async () => {
  const c = card(noteOf('Memo'))
  c.write('a'.repeat(301))
  await c.keep()
  c.elsewhere('a', 'Of another tab')
  c.beside('a', true)
  c.beside('a', false)
  await c.keep()
  expect(c.text()).toBe('a'.repeat(301))
  expect(c.says()).toBe('tooLong')
  expect(c.deps.save).not.toHaveBeenCalled()
  c.write('Short')
  await c.keep()
  expect(c.text()).toBe('Of another tab\nShort')
})

test('F48-AC124: Given a memo that is not kept yet, or on its way, When its note is another one by now, Then what is written stays on the card', async () => {
  const c = card(noteOf('Memo'))
  c.write('Written here')
  c.elsewhere('a', 'Of another tab')
  expect(c.text()).toBe('Written here')
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  const kept = c.keep()
  // Taken back to what the service had, while the other is on its way.
  c.write('Memo')
  c.elsewhere('a', 'Written here')
  expect(c.text()).toBe('Memo')
  answer.resolve({ kind: 'saved', note: noteOf('Written here') })
  await kept
  expect(c.sent().at(-1)).toEqual(['a', 'Memo'])
})

test('F48-AC124: Given a page that has got a note while the card was out, When the memo is sent, Then the card has both, and keeps them in that note', async () => {
  const c = card()
  c.deps.save.mockResolvedValueOnce({
    kind: 'there',
    note: noteOf('Of before'),
  })
  c.write('Memo')
  await c.keep()
  expect(c.text()).toBe('Of before\nMemo')
  expect(c.sent()).toEqual([
    ['new', 'Memo'],
    ['a', 'Of before\nMemo'],
  ])
  expect(c.says()).toBe('savedShort')
})

test('F48-AC141: Given a session that ended, When the memo is sent, Then its reader is to sign in with all that is written by then, and where the card is closed it goes on the sheet', async () => {
  const c = card(noteOf('Memo'))
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  c.write('Memo, and')
  const sending = c.keep()
  c.write('Memo, and more ')
  answer.resolve({ kind: 'login' })
  await sending
  const sheet = { kind: 'edit', id: 'a', page: 9, was: 'Memo' }
  expect(c.deps.login).toHaveBeenCalledExactlyOnceWith(sheet, 'Memo, and more')
  expect(c.deps.left).not.toHaveBeenCalled()
  c.deps.save.mockResolvedValueOnce({ kind: 'login' })
  await c.close()
  expect(c.deps.login).toHaveBeenCalledOnce()
  expect(c.deps.left).toHaveBeenCalledExactlyOnceWith({
    sheet,
    text: 'Memo, and more',
    why: 'changeError',
  })
  expect(c.deps.saved).not.toHaveBeenCalled()
})

test.each([
  ['fails', 'Memo', 'failed', 'changeError'],
  ['refuses the account', 'Memo', 'forbidden', 'changeForbidden'],
  ['would get too much', 'a'.repeat(301), 'saved', 'tooLong'],
] as const)(
  'F48-AC141: Given a service that %s, When the card is closed with a memo, Then that goes on the sheet with the reason, and not before',
  async (_, text, kind, why) => {
    const c = card()
    if (kind !== 'saved') c.deps.save.mockResolvedValue({ kind })
    c.write(text)
    await c.keep()
    expect(c.says()).toBe(why)
    expect(c.deps.left).not.toHaveBeenCalled()
    await c.close()
    expect(c.deps.left).toHaveBeenCalledExactlyOnceWith({
      sheet: { kind: 'new', page: 9 },
      text,
      why,
    })
  },
)

test('F48-AC141: Given a card that is closed, When its memo is kept, or was emptied and the note could not be deleted, or the card is out again before the answer, Then nothing goes on the sheet', async () => {
  const kept = card()
  kept.write('Memo')
  await kept.close()

  const emptied = card(noteOf('Memo'))
  emptied.deps.remove.mockResolvedValue({ kind: 'failed' })
  emptied.write('')
  await emptied.close()

  const again = card()
  const answer = Promise.withResolvers<SheetResult>()
  again.deps.save.mockReturnValueOnce(answer.promise)
  again.write('Memo')
  const closing = again.close()
  again.open(9)
  answer.resolve({ kind: 'failed' })
  await closing
  expect(again.says()).toBe('changeError')

  for (const c of [kept, emptied, again])
    expect(c.deps.left).not.toHaveBeenCalled()
})

test('F48-AC141: Given a memo on its way, When the card is closed, out again and closed once more before it fails, Then it goes on the sheet once', async () => {
  const c = card()
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  c.write('Memo')
  const first = c.close()
  c.open(9)
  expect(c.text()).toBe('Memo')
  const second = c.close()
  answer.resolve({ kind: 'failed' })
  await Promise.all([first, second])
  expect(c.deps.left).toHaveBeenCalledOnce()
})

test('F48-AC141: Given a memo whose note was deleted elsewhere, When that is found out as the card goes, Then the memo goes on the sheet as a new one, but not where its reader was told and let it go', async () => {
  const told = card(noteOf('Memo'))
  const untold = card(noteOf('Memo'))
  for (const c of [told, untold]) {
    c.deps.save.mockResolvedValueOnce({ kind: 'gone' })
    c.write('Changed')
  }
  await told.keep()
  await told.close()
  expect(told.deps.left).not.toHaveBeenCalled()
  await untold.close()
  expect(untold.deps.left).toHaveBeenCalledExactlyOnceWith({
    sheet: { kind: 'new', page: 9 },
    text: 'Changed',
    why: 'gone',
  })
})

test('F48-AC119: Given the card with a note, When that is deleted beside the slides, Then the card is empty, and has it again with what was changed when it is back', async () => {
  const c = card(noteOf('Memo'))
  c.beside('other', true)
  expect(c.text()).toBe('Memo')
  c.write('Memo, changed')
  c.beside('a', true)
  expect(c.text()).toBe('')
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.deps.save).not.toHaveBeenCalled()
  expect(c.deps.remove).not.toHaveBeenCalled()
  c.beside('a', false)
  expect(c.text()).toBe('Memo, changed')
  await vi.advanceTimersByTimeAsync(0)
  expect(c.sent()).toEqual([['a', 'Memo, changed']])
})

test('F48-AC119: Given the note of the card was deleted beside the slides, When something else is written, Then that is a new note, whatever becomes of the first', async () => {
  const c = card(noteOf('Memo'))
  c.beside('a', true)
  c.write('Other')
  await vi.advanceTimersByTimeAsync(700)
  expect(c.sent()).toEqual([['new', 'Other']])
  c.beside('a', false)
  expect(c.text()).toBe('Other')
})

test('F48-AC119: Given a memo that is on its way, When its note is deleted beside the slides, Then the answer changes nothing', async () => {
  const c = card(noteOf('Memo'))
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  c.write('Changed')
  const kept = c.keep()
  c.beside('a', true)
  // What is written meanwhile waits for it, and is not forgotten.
  c.write('Other')
  await vi.advanceTimersByTimeAsync(700)
  expect(c.sent()).toEqual([['a', 'Changed']])
  answer.resolve({ kind: 'saved', note: noteOf('Changed') })
  await kept
  expect(c.sent()).toEqual([
    ['a', 'Changed'],
    ['new', 'Other'],
  ])
  expect(c.deps.saved).toHaveBeenCalledExactlyOnceWith(noteOf('Other', 'new'))
})

test('F48-AC119: Given a memo that is on its way, When its note is deleted beside the slides and nothing else written, Then the card does not say that it is kept', async () => {
  const c = card(noteOf('Memo'))
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  c.write('Changed')
  const kept = c.keep()
  c.beside('a', true)
  answer.resolve({ kind: 'saved', note: noteOf('Changed') })
  await kept
  expect(c.deps.saved).not.toHaveBeenCalled()
  expect(c.says()).toBeNull()
})

test('F48-AC119: Given a card that was closed with a memo the service had refused, When its note was edited elsewhere, deleted and had back, Then the memo does not come over it', async () => {
  const c = card(noteOf('Memo'))
  c.deps.save.mockResolvedValueOnce({ kind: 'failed' })
  c.write('A draft')
  await c.close()
  c.beside('a', true)
  c.beside('a', false)
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.sent()).toEqual([['a', 'A draft']])
})

test('F48-AC119: Given a note that was deleted a moment before the card is out, When it is had back, Then the card has it, unless one has begun to write', () => {
  for (const [written, shown] of [
    ['', 'Memo'],
    ['Other', 'Other'],
  ]) {
    const c = card()
    c.write(written)
    c.deps.there.mockReturnValue(noteOf('Memo'))
    c.beside('a', false)
    expect(c.text()).toBe(shown)
  }
})

test('F48-AC124: Given a memo that is still being kept, When the card is out again on that page, Then one goes on with it, and on another page there is what that has', async () => {
  const c = card()
  const answer = Promise.withResolvers<SheetResult>()
  c.deps.save.mockReturnValueOnce(answer.promise)
  c.write('Memo')
  const kept = c.keep()
  c.open(9)
  expect(c.text()).toBe('Memo')
  c.deps.there.mockReturnValueOnce(noteOf('That of ten'))
  c.open(10)
  expect(c.text()).toBe('That of ten')
  answer.resolve({ kind: 'saved', note: noteOf('Memo', 'nine') })
  await kept
  expect(c.deps.saved).toHaveBeenCalledExactlyOnceWith(noteOf('Memo', 'nine'))
  expect(c.sent()).toEqual([['new', 'Memo']])
  c.write('That of ten, too')
  await c.keep()
  expect(c.sent().at(-1)).toEqual(['a', 'That of ten, too'])
})

test('Given a page that ends, When its time comes, Then nothing is sent', async () => {
  const c = card()
  c.write('Memo')
  c.dispose()
  await vi.advanceTimersByTimeAsync(5000)
  expect(c.deps.save).not.toHaveBeenCalled()
})
