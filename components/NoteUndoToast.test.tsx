import { createRoot } from '@barefootjs/client'
import { expect, test, vi } from 'vitest'
import { NoteUndoToast } from './NoteUndoToast'

vi.mock('../src/sticky-notes/note-said-client')

test.each([
  ['ja', '付箋を削除しました', '元に戻す', '付箋を削除できませんでした。'],
  ['en', 'Note deleted', 'Undo', 'Could not delete the note.'],
] as const)(
  'Given a fresh %s page, the polite toast starts hidden with localized actions',
  (lang, deleted, undo, failed) => {
    const html = createRoot((dispose) => {
      try {
        return String(NoteUndoToast({ lang }))
      } finally {
        dispose()
      }
    })
    expect(html).toContain('role="status" aria-live="polite" hidden')
    for (const text of [deleted, undo, failed]) expect(html).toContain(text)
  },
)
