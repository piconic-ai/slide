import { expect, test, vi } from 'vitest'
import { createStickyDialog } from './viewer-note-controller'
import { deleteFixture } from './test-pending-delete'

test.each(['sticky', 'end card'] as const)(
  'F48-AC74: Given a pending save, when %s resumes first then only that dialog opens',
  async (first) => {
    let stickyOpen = false
    let cardOpen = false
    const save = Promise.withResolvers<{ kind: 'saved'; id: string }>()
    const { store } = deleteFixture()
    const dialog = createStickyDialog({
      isOpen: () => stickyOpen,
      showModal: () => {
        stickyOpen = true
      },
      handOff: () => cardOpen,
      page: () => 2,
      load: async () => ({ kind: 'loaded', note: null }),
      write: () => save.promise,
      schedule: vi.fn(),
      cancel: vi.fn(),
      deletes: () => store,
      close: vi.fn(),
      setHasNote: vi.fn(),
      setReady: vi.fn(),
      setMemo: vi.fn(),
      setColor: vi.fn(),
      setSaved: vi.fn(),
      setMessage: vi.fn(),
      focusTrigger: vi.fn(),
      focusMemo: vi.fn(),
      focusMemoUnlessMoved: vi.fn(),
      saved: vi.fn(),
      login: vi.fn(),
    })
    await dialog.open()
    dialog.edit('draft', 'green')
    stickyOpen = false
    dialog.closed()
    async function openCard() {
      await dialog.settled()
      if (!stickyOpen) cardOpen = true
    }
    const openings =
      first === 'sticky'
        ? [dialog.open(), openCard()]
        : [openCard(), dialog.open()]
    save.resolve({ kind: 'saved', id: 'one' })
    await Promise.all(openings)
    expect(stickyOpen).toBe(first === 'sticky')
    expect(cardOpen).toBe(first === 'end card')
  },
)
