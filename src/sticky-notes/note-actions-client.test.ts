import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { saveMark } from './mark-client'
import { createNoteActions, type NoteAct } from './note-actions-client'
import type { ViewerNote } from './viewer-list'

vi.mock('./mark-client')
beforeEach(() => vi.resetAllMocks())
afterEach(() => vi.unstubAllGlobals())

function actions() {
  const note: ViewerNote = {
    id: 'a',
    page: 3,
    color: 'yellow',
    marked: false,
    note: 'Memo',
    createdAt: 1,
  }
  const deps = {
    find: (id: string) => (id === 'a' ? note : undefined),
    showMark: vi.fn((_id: string, marked: boolean) => {
      note.marked = marked
    }),
    settleMark: vi.fn(),
    edit: vi.fn(),
    remove: vi.fn(),
    quote: () => 'Memo\n— Talk',
    say: vi.fn(),
  }
  return { ...createNoteActions(deps), deps, note }
}
const settled = () => new Promise(setImmediate)

test('F48-AC116: Given a note, When one of its menu is chosen, Then it is done with that note, and nothing is with one that is gone', () => {
  const { act, deps, note } = actions()
  act('edit', 'a')
  act('remove', 'a')
  for (const what of ['edit', 'mark', 'copy', 'remove'] as NoteAct[])
    act(what, 'gone')
  expect(deps.edit).toHaveBeenCalledExactlyOnceWith(note)
  expect(deps.remove).toHaveBeenCalledExactlyOnceWith(note)
  expect(deps.showMark).not.toHaveBeenCalled()
  // What it said of the last thing is over.
  expect(deps.say.mock.calls).toEqual([
    ['a', null],
    ['a', null],
  ])
})

test('F48-AC118: Given a clipboard that takes it or not, When a note is copied, Then the memo goes with its source, and the note says what came of it', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const { act, deps } = actions()
  act('copy', 'a')
  await settled()
  expect(writeText).toHaveBeenCalledExactlyOnceWith('Memo\n— Talk')
  expect(deps.say).toHaveBeenLastCalledWith('a', 'copied')
  writeText.mockRejectedValue(new Error('denied'))
  act('copy', 'a')
  await settled()
  expect(deps.say).toHaveBeenLastCalledWith('a', 'copyFailed')
})

test('F48-AC120: Given a marker that is drawn and taken away at once, When the first answer comes, Then what was chosen last is saved after it, and it is shown throughout', async () => {
  const first = Promise.withResolvers<boolean>()
  vi.mocked(saveMark).mockReturnValueOnce(first.promise).mockResolvedValue(true)
  const { act, deps } = actions()
  act('mark', 'a')
  act('mark', 'a')
  act('mark', 'a')
  act('mark', 'a')
  expect(deps.showMark.mock.calls.map(([, marked]) => marked)).toEqual([
    true,
    false,
    true,
    false,
  ])
  expect(deps.settleMark).not.toHaveBeenCalled()
  first.resolve(true)
  await settled()
  expect(vi.mocked(saveMark).mock.calls).toEqual([
    ['a', true],
    ['a', false],
  ])
  expect(deps.settleMark).toHaveBeenCalledExactlyOnceWith('a')
  // The next one starts from what is saved now.
  act('mark', 'a')
  await settled()
  expect(saveMark).toHaveBeenLastCalledWith('a', true)
})

test('F48-AC120: Given a marker that cannot be saved, When it is drawn, Then it goes back, and the note says so', async () => {
  vi.mocked(saveMark).mockResolvedValue(false)
  const { act, deps, note } = actions()
  act('mark', 'a')
  expect(note.marked).toBe(true)
  await settled()
  expect(note.marked).toBe(false)
  expect(deps.say).toHaveBeenLastCalledWith('a', 'changeError')
})

test('F48-AC120: Given a marker that waits for the answer to the one before, When the page is left, Then it is saved on the way', () => {
  vi.mocked(saveMark).mockReturnValue(new Promise(() => {}))
  const { act, leave } = actions()
  act('mark', 'a')
  leave()
  expect(saveMark).toHaveBeenCalledOnce()
  act('mark', 'a')
  leave()
  expect(saveMark).toHaveBeenLastCalledWith('a', false)
})
