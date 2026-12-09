import { expect, test, vi } from 'vitest'
import {
  createExternalNoteList,
  watchExternalNoteMarker,
} from './external-note-list-client'
import { deleteFixture } from './test-pending-delete'
import type { ViewerNote } from './viewer-list'

const first: ViewerNote = {
  id: 'a',
  page: null,
  note: 'one',
  color: 'red',
  createdAt: 1,
}
const second = { ...first, id: 'b' }

function listFixture() {
  const attributes = new Set<string>()
  const deck = Object.assign(new EventTarget(), {
    hasAttribute: (name: string) => attributes.has(name),
    toggleAttribute(name: string, value: boolean) {
      if (value) attributes.add(name)
      else attributes.delete(name)
    },
  }) as unknown as HTMLElement
  const { store } = deleteFixture()
  const paint = vi.fn()
  const stopMarker = watchExternalNoteMarker(deck, paint)
  const setNotes = vi.fn()
  const refresh = vi.fn()
  let editing: ViewerNote | null = first
  const list = createExternalNoteList(
    () => store,
    () => deck,
    setNotes,
    () => editing,
    (value) => {
      editing = value
    },
    refresh,
  )
  const disconnect = list.connect()
  return {
    list,
    store,
    paint,
    stopMarker,
    disconnect,
    refresh,
    setNotes,
    editing: () => editing,
  }
}

test('Given an external note being edited, when hidden and undone across a reload, then its editor closes and its marker and latest text return', () => {
  const { list, store, paint, refresh, setNotes, editing } = listFixture()
  list.replace([first])
  store.remove({ ...first, restore: vi.fn() })
  expect(setNotes).toHaveBeenLastCalledWith([])
  expect(editing()).toBeNull()
  list.replace([{ ...first, note: 'updated' }])
  store.undo(first.id)
  expect(setNotes).toHaveBeenLastCalledWith([{ ...first, note: 'updated' }])
  expect(paint.mock.calls.flat()).toEqual([false, true, false, true])
  expect(refresh).not.toHaveBeenCalled()
})

test('Given two external notes, when a deletion commits, then only the other row survives later edits and only mounted listeners update', async () => {
  const { list, store, paint, refresh, setNotes, disconnect, stopMarker } =
    listFixture()
  list.replace([first, second])
  store.remove({ ...first, restore: vi.fn() })
  await store.commitNow(first.id)
  expect(refresh).toHaveBeenCalledOnce()
  list.change(second.id, { color: 'green' })
  expect(setNotes).toHaveBeenLastCalledWith([{ ...second, color: 'green' }])
  list.change(second.id)
  expect(setNotes).toHaveBeenLastCalledWith([])
  expect(paint.mock.calls.flat()).toEqual([false, true, false])
  stopMarker()
  list.replace([second])
  disconnect()
  store.remove({ ...second, restore: vi.fn() })
  expect(setNotes).toHaveBeenLastCalledWith([second])
  expect(paint).toHaveBeenCalledTimes(3)
})
