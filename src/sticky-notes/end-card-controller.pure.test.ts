import { deleteFixture } from './test-pending-delete'
import type { DeleteResult } from './pending-delete'
import { describe, expect, test, vi } from 'vitest'
import { createEndCardController } from './end-card-controller'
import type { loadCardMemo, writeCardMemo } from './end-card-client'

function fixture(
  options: { signedOut?: boolean; returning?: boolean; page?: 1 | 2 } = {},
) {
  const url = 'https://example.org/talk'
  const page = {
    currentSlide: options.page === 1 ? '/talk' : '/talk/2',
    slideTotal: String(options.page ?? 2),
  }
  let now = 0
  const timers = new Map<() => void, number>()
  async function advance(ms: number) {
    now += ms
    for (const [callback, deadline] of timers) {
      if (deadline <= now) {
        timers.delete(callback)
        callback()
      }
    }
    // Let showUncovered resume after an already-settled save.
    await Promise.resolve()
  }
  let open = false
  const disconnect = vi.fn()
  const restoreFocus = vi.fn()
  const { store, commit } = deleteFixture()
  const deps = {
    deletes: () => store,
    url,
    endpoint: options.signedOut ? null : '/notes',
    href: () =>
      url + '/2?q=1' + (options.returning ? '&sticky=card' : '') + '#end',
    page: () => page,
    schedule(callback: () => void, delay: number) {
      timers.set(callback, now + delay)
      return callback
    },
    cancel(timer?: () => void) {
      if (timer) timers.delete(timer)
    },
    write: vi
      .fn<typeof writeCardMemo>()
      .mockResolvedValue({ kind: 'saved', id: 'one' }),
    assign: vi.fn(),
    replace: vi.fn(),
    listen: vi.fn(() => disconnect),
    fullscreen: vi.fn(() => false),
    settled: vi.fn(() => Promise.resolve()),
    dialogOpen: vi.fn(() => false),
    promptLogin: vi.fn(),
    notifySaved: vi.fn(),
    markOpen: vi.fn(),
    setMemo: vi.fn(),
    setReady: vi.fn(),
    setHasNote: vi.fn(),
    load: vi
      .fn<typeof loadCardMemo>()
      .mockResolvedValue({ kind: 'loaded', note: null }),
    focusCard: vi.fn(),
    captureFocus: () => restoreFocus,
    open: () => open,
    setOpen: (value: boolean) => {
      open = value
    },
    setColor: vi.fn(),
    setUrl: vi.fn(),
    setSlide: vi.fn(),
    setSaved: vi.fn(),
    setError: vi.fn(),
  }
  const card = createEndCardController(deps)
  card.mount()
  return { card, store, commit, deps, page, advance, disconnect, restoreFocus }
}

test('F48-AC22/33: Given a brief last-page visit, when the reader leaves and returns, then only a full second opens the card', async () => {
  const { card, deps, page, advance, restoreFocus } = fixture()
  await advance(999)
  expect(deps.open()).toBe(false)
  page.currentSlide = '/talk'
  card.refresh()
  await advance(1000)
  expect(deps.open()).toBe(false)
  page.currentSlide = '/talk/2'
  card.refresh()
  await advance(999)
  card.refresh()
  await advance(1)
  expect(deps.open()).toBe(true)
  expect(card.notePage()).toBe(2)
  expect(deps.setUrl).toHaveBeenLastCalledWith(deps.url + '/2')
  expect(deps.setSlide).toHaveBeenLastCalledWith('/talk/2')
  page.currentSlide = '/talk'
  card.refresh()
  expect(restoreFocus).toHaveBeenCalledOnce()
  page.currentSlide = '/talk/2'
  card.refresh()
  await advance(1000)
  expect(deps.focusCard).toHaveBeenCalledTimes(2)
})

test('F48-AC38: Given Escape during composition or another dialog, when Escape later dismisses the card, then it stays closed on return', async () => {
  const { card, deps, page, advance } = fixture()
  const escape = { key: 'Escape', isComposing: false }
  card.escape(escape)
  await advance(1000)
  card.escape({ ...escape, key: 'Tab' })
  card.escape({ ...escape, isComposing: true })
  deps.dialogOpen.mockReturnValue(true)
  card.escape(escape)
  expect(deps.open()).toBe(true)
  deps.dialogOpen.mockReturnValue(false)
  card.escape(escape)
  page.currentSlide = '/talk'
  card.refresh()
  page.currentSlide = '/talk/2'
  card.refresh()
  await advance(1000)
  expect(deps.open()).toBe(false)
})

test('F48-AC33/42: Given a login return, when mounted and later toggling fullscreen, then the marker is consumed once and fullscreen suppresses the card', async () => {
  const { card, deps, advance } = fixture({ returning: true })
  expect(deps.open()).toBe(true)
  expect(deps.settled).not.toHaveBeenCalled()
  expect(deps.replace.mock.calls[0][0].href).toBe(deps.url + '/2?q=1#end')
  deps.fullscreen.mockReturnValue(true)
  card.refresh()
  await advance(1000)
  expect(deps.open()).toBe(false)
  deps.fullscreen.mockReturnValue(false)
  card.refresh()
  expect(deps.open()).toBe(false)
  await advance(1000)
  expect(deps.open()).toBe(true)
})

test('F48-AC66: Given a color-only edit, when text is debounced and then flushed on blur, then one note is created and patched', async () => {
  const { card, deps, advance } = fixture({ returning: true })
  await Promise.resolve()
  card.edit('', 'red')
  await advance(700)
  card.edit('a', 'red')
  await advance(699)
  card.edit('ab', 'red')
  await advance(699)
  expect(deps.write).not.toHaveBeenCalled()
  await advance(1)
  await Promise.resolve()
  expect(deps.write).toHaveBeenCalledWith('/notes', {
    kind: 'create',
    body: { note: 'ab', color: 'red', page: 2 },
  })
  card.edit('', 'red')
  await card.flush()
  await advance(700)
  expect(deps.write).toHaveBeenCalledTimes(2)
  expect(deps.write).toHaveBeenLastCalledWith('/notes', {
    kind: 'update',
    id: 'one',
    body: { note: '' },
  })
  expect(deps.notifySaved).toHaveBeenCalledTimes(2)
  expect(deps.setSaved).toHaveBeenLastCalledWith(true)
})

test('F48-AC66: Given a pending create, when another edit is flushed, then completion writes the queued change and a 404 waits for a new edit', async () => {
  const { card, deps } = fixture({ returning: true })
  await Promise.resolve()
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof writeCardMemo>>>()
  deps.write
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ kind: 'gone' })
  card.edit('first', 'red')
  const saving = card.flush()
  card.edit('second', 'red')
  await card.flush()
  expect(deps.write).toHaveBeenCalledTimes(1)
  pending.resolve({ kind: 'saved', id: 'one' })
  await saving
  expect(deps.write).toHaveBeenLastCalledWith('/notes', {
    kind: 'update',
    id: 'one',
    body: { note: 'second' },
  })
  expect(deps.setError).toHaveBeenLastCalledWith('gone')
  await card.flush()
  expect(deps.write).toHaveBeenCalledTimes(2)
  card.edit('third', 'red')
  deps.write.mockResolvedValueOnce({ kind: 'failed' })
  await card.flush()
  expect(deps.setError).toHaveBeenLastCalledWith('changeError')
})

test.each([1, 2] as const)(
  'F48-AC66/42: Given page %i and an overlong memo, when shortened and the writer requires login, then the redirect preserves the page',
  async (page) => {
    const { card, deps, advance } = fixture({ page })
    const path = page === 1 ? '/talk' : '/talk/2'
    await advance(1000)
    await Promise.resolve()
    card.edit('🌸'.repeat(301), 'red')
    await card.flush()
    expect(deps.write).not.toHaveBeenCalled()
    expect(deps.setError).toHaveBeenLastCalledWith('tooLong')
    deps.write.mockResolvedValueOnce({ kind: 'login' })
    card.edit('ok', 'red')
    await card.flush()
    expect(deps.assign).toHaveBeenCalledWith(
      '/login?to=' + encodeURIComponent(path + '?sticky=card'),
    )
  },
)

test.each([false, true])(
  'F48-AC42: Given signedOut=%s, when requesting memo input, then only a visitor opens the login prompt',
  async (signedOut) => {
    const { card, deps } = fixture({ signedOut, returning: true })
    await Promise.resolve()
    const event = { preventDefault: vi.fn() }
    expect(card.requireLogin(event)).toBe(signedOut)
    expect(event.preventDefault).toHaveBeenCalledTimes(Number(signedOut))
    expect(deps.promptLogin).toHaveBeenCalledTimes(Number(signedOut))
    card.edit('memo', 'red')
    await card.flush()
    expect(deps.write).toHaveBeenCalledTimes(Number(!signedOut))
  },
)

test('F48-AC33/66: Given pending display and save timers, when cleaned up, then no timer fires and the viewer is unmarked and disconnected', async () => {
  const { card, deps, advance, disconnect } = fixture()
  card.edit('memo', 'red')
  card.cleanup()
  await advance(1000)
  expect(deps.open()).toBe(false)
  expect(deps.write).not.toHaveBeenCalled()
  expect(deps.markOpen).toHaveBeenLastCalledWith(false)
  expect(disconnect).toHaveBeenCalledOnce()
})

test('F48-AC66: Given a saved final-page memo, when editing and reopening the card, then its memo and color return without another POST', async () => {
  const { card, deps, page, advance } = fixture()
  const note = {
    id: 'one',
    page: 2,
    note: 'saved',
    color: 'green',
    marked: false,
    createdAt: 1,
  } as const
  deps.load.mockResolvedValue({ kind: 'loaded', note })
  await advance(1000)
  await Promise.resolve()
  expect(deps.setMemo).toHaveBeenLastCalledWith('saved')
  expect(deps.setColor).toHaveBeenLastCalledWith('green')
  card.edit('revised', 'green')
  await card.flush()
  deps.load.mockResolvedValue({
    kind: 'loaded',
    note: { ...note, note: 'revised' },
  })
  page.currentSlide = '/talk'
  card.refresh()
  page.currentSlide = '/talk/2'
  card.refresh()
  await advance(1000)
  await Promise.resolve()
  await Promise.resolve()
  expect(deps.setMemo).toHaveBeenLastCalledWith('revised')
  await card.flush()
  expect(deps.write.mock.calls).toEqual([
    ['/notes', { kind: 'update', id: 'one', body: { note: 'revised' } }],
  ])
})

test('F48-AC66: Given a pending or failed load, when trying to edit, then the card stays read-only and never writes', async () => {
  const { card, deps, advance } = fixture()
  deps.load.mockResolvedValue({ kind: 'failed' })
  await advance(1000)
  card.edit('too early', 'red')
  await Promise.resolve()
  expect(deps.setError).toHaveBeenLastCalledWith('loadError')
  card.edit('after error', 'red')
  await card.flush()
  expect(deps.setReady).toHaveBeenLastCalledWith(false)
  expect(deps.write).not.toHaveBeenCalled()
})

test('F48-AC66: Given an ended session, when the card opens by itself and cannot load, then it says so without leaving the page', async () => {
  const { deps, advance } = fixture()
  deps.load.mockResolvedValue({ kind: 'login' })
  await advance(1000)
  await vi.waitFor(() =>
    expect(deps.setError).toHaveBeenLastCalledWith('loadError'),
  )
  expect(deps.assign).not.toHaveBeenCalled()
  expect(deps.setReady).toHaveBeenLastCalledWith(false)
})

test('F03-AC216: Given the final page, when the card opens, then its memo still belongs to that page', async () => {
  const { deps, advance } = fixture()
  await advance(1000)
  expect(deps.load).toHaveBeenCalledWith('/notes', 2)
})

test('F48-AC43: Given the sticky dialog opened during the wait, when the second passes then the card waits, and once the dialog closes it opens a second later', async () => {
  const { card, deps, advance } = fixture()
  deps.dialogOpen.mockReturnValue(true)
  await advance(1000)
  expect(deps.open()).toBe(false)
  deps.dialogOpen.mockReturnValue(false)
  card.refresh()
  await advance(999)
  expect(deps.open()).toBe(false)
  await advance(1)
  expect(deps.open()).toBe(true)
})

test('F48-AC128: Given the last page in view for half a second, When the sheet comes out and goes away, Then the card comes a second after that', async () => {
  const { card, deps, advance } = fixture()
  await advance(500)
  deps.dialogOpen.mockReturnValue(true)
  card.refresh()
  await advance(100)
  deps.dialogOpen.mockReturnValue(false)
  card.refresh()
  await advance(999)
  expect(deps.open()).toBe(false)
  await advance(1)
  expect(deps.open()).toBe(true)
})

describe.each(['undo', 'failure'] as const)('restore via %s', (outcome) => {
  test.each([
    { edit: 'color', note: 'saved', color: 'green', body: { color: 'green' } },
    { edit: 'text', note: 'draft', color: 'red', body: { note: 'draft' } },
    { edit: 'none', note: 'saved', color: 'red', body: null },
  ] as const)(
    'Given a $edit edit before delete, restoration saves only pending changes',
    async ({ note, color, body }) => {
      const { card, store, commit, deps, advance } = fixture()
      deps.load.mockResolvedValue({
        kind: 'loaded',
        note: {
          id: 'old',
          note: 'saved',
          color: 'red',
          page: 2,
          marked: false,
          createdAt: 1,
        },
      })
      await advance(1000)
      await Promise.resolve()
      if (body) card.edit(note, color)
      card.remove()
      expect(deps.open()).toBe(true)
      expect(deps.setMemo).toHaveBeenLastCalledWith('')
      expect(deps.setColor).toHaveBeenLastCalledWith('yellow')
      expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
      await advance(700)
      expect(deps.write).not.toHaveBeenCalled()
      if (outcome === 'undo') store.undo('old')
      else {
        commit.mockResolvedValue('failed')
        await store.commitNow('old')
      }
      expect(deps.setMemo).toHaveBeenLastCalledWith(note)
      expect(deps.setColor).toHaveBeenLastCalledWith(color)
      expect(deps.setHasNote).toHaveBeenLastCalledWith(true)
      await advance(701)
      expect(deps.write.mock.calls).toEqual(
        body ? [['/notes', { kind: 'update', id: 'old', body }]] : [],
      )
    },
  )
})

const loaded = {
  id: 'old',
  note: 'original',
  color: 'green',
  page: 2,
  marked: false,
  createdAt: 1,
} as const
const beside = { id: 'old', page: 2 }

test('F48-AC119: Given the card open on a note, When that is deleted from its menu beside the slides, Then the card goes empty, has it again when it comes back, and else what is written next is a new note', async () => {
  const { store, card, deps, advance } = fixture()
  deps.load.mockResolvedValue({ kind: 'loaded', note: loaded })
  await advance(1000)
  await Promise.resolve()
  store.remove(beside)
  expect(deps.open()).toBe(true)
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
  store.undo('old')
  expect(deps.setMemo).toHaveBeenLastCalledWith('original')
  expect(deps.setHasNote).toHaveBeenLastCalledWith(true)
  store.remove(beside)
  await store.commitNow('old')
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  card.edit('another', 'yellow')
  await card.flush()
  expect(deps.write.mock.calls).toEqual([
    [
      '/notes',
      { kind: 'create', body: { page: 2, note: 'another', color: 'yellow' } },
    ],
  ])
})

test('F48-AC119: Given the card with its note still on the way, or with none, When the note of a page is deleted beside the slides, Then only that one is not in the card', async () => {
  const { store, deps, advance } = fixture()
  const answer =
    Promise.withResolvers<Awaited<ReturnType<typeof loadCardMemo>>>()
  deps.load.mockReturnValue(answer.promise)
  await advance(1000)
  await Promise.resolve()
  store.remove({ ...beside, id: 'other', page: 1 })
  store.remove(beside)
  answer.resolve({ kind: 'loaded', note: loaded })
  await vi.waitFor(() => expect(deps.setReady).toHaveBeenLastCalledWith(true))
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  store.undo('other')
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  store.undo('old')
  expect(deps.setMemo).toHaveBeenLastCalledWith('original')
})

test('F48-AC119: Given a card that was closed with a draft that could not be saved, When its note was edited elsewhere, deleted and had back, Then the draft does not come over it', async () => {
  const { store, card, deps, advance } = fixture()
  deps.load.mockResolvedValue({ kind: 'loaded', note: loaded })
  await advance(1000)
  await Promise.resolve()
  deps.write.mockResolvedValueOnce({ kind: 'failed' })
  card.edit('a draft', 'green')
  card.close()
  await vi.waitFor(() =>
    expect(deps.setError).toHaveBeenCalledWith('changeError'),
  )
  expect(deps.write).toHaveBeenCalledOnce()
  store.remove(beside)
  store.undo('old')
  await advance(1000)
  expect(deps.write).toHaveBeenCalledOnce()
})

test('Given a page that ends, When a note is deleted after it, Then its card does nothing', async () => {
  const { store, card, deps, advance } = fixture()
  deps.load.mockResolvedValue({ kind: 'loaded', note: loaded })
  await advance(1000)
  await Promise.resolve()
  card.cleanup()
  deps.setMemo.mockClear()
  store.remove(beside)
  expect(deps.setMemo).not.toHaveBeenCalled()
})

test('opening and then typing on a pending page wait for DELETE before load and create', async () => {
  const { card, store, commit, deps, advance } = fixture()
  const first = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValueOnce(first.promise)
  store.remove({ id: 'old', page: 2 })
  await advance(1000)
  expect(commit).toHaveBeenCalledOnce()
  expect(deps.load).not.toHaveBeenCalled()
  first.resolve('deleted')
  await vi.waitFor(() => expect(deps.setReady).toHaveBeenLastCalledWith(true))
  card.edit('one', 'red')
  await card.flush()
  card.remove()
  const second = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValueOnce(second.promise)
  card.edit('replacement', 'yellow')
  const saving = card.flush()
  expect(commit).toHaveBeenCalledTimes(2)
  expect(deps.write).toHaveBeenCalledTimes(1)
  second.resolve('deleted')
  await saving
  expect(deps.write).toHaveBeenLastCalledWith('/notes', {
    kind: 'create',
    body: { page: 2, note: 'replacement', color: 'yellow' },
  })
})

test('deleting while a PATCH is in flight discards its queued follow-up edit', async () => {
  const { card, deps, advance } = fixture()
  deps.load.mockResolvedValue({
    kind: 'loaded',
    note: {
      id: 'old',
      page: 2,
      note: 'original',
      color: 'green',
      marked: false,
      createdAt: 1,
    },
  })
  await advance(1000)
  await Promise.resolve()
  const patch =
    Promise.withResolvers<Awaited<ReturnType<typeof writeCardMemo>>>()
  deps.write.mockReturnValueOnce(patch.promise)
  card.edit('sent', 'green')
  const writing = card.flush()
  card.edit('queued', 'red')
  card.remove()
  patch.resolve({ kind: 'saved', id: 'old' })
  await writing
  await advance(700)
  expect(deps.write).toHaveBeenCalledTimes(1)
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
})

test('typing during a failed delete patches the restored id with the latest memo', async () => {
  const { card, deps, advance, commit } = fixture()
  deps.load.mockResolvedValue({
    kind: 'loaded',
    note: {
      id: 'old',
      note: 'original',
      color: 'red',
      page: 2,
      marked: false,
      createdAt: 1,
    },
  })
  await advance(1000)
  await Promise.resolve()
  card.remove()
  const deletion = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValue(deletion.promise)
  card.edit('new', 'yellow')
  const saving = card.flush()
  card.edit('newest', 'yellow')
  deletion.resolve('failed')
  await saving
  expect(deps.setMemo).toHaveBeenLastCalledWith('newest')
  expect(deps.setColor).toHaveBeenLastCalledWith('red')
  expect(deps.write.mock.calls).toEqual([
    ['/notes', { kind: 'update', id: 'old', body: { note: 'newest' } }],
  ])
})

test('end card offers saved-note actions only between successful creation and a gone response', async () => {
  const { card, deps, advance } = fixture()
  await advance(1000)
  await Promise.resolve()
  card.edit('first', 'green')
  const saving = card.flush()
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
  await saving
  expect(deps.setHasNote).toHaveBeenLastCalledWith(true)
  deps.write.mockResolvedValueOnce({ kind: 'gone' })
  card.edit('updated', 'green')
  await card.flush()
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
})

test('Given a replacement draft awaiting DELETE, when the card is disposed before failure, then restoration and the waiting flush leave the disposed view alone', async () => {
  const { card, deps, advance, commit } = fixture()
  card.remove()
  deps.load.mockResolvedValue({
    kind: 'loaded',
    note: {
      id: 'old',
      note: 'original',
      color: 'green',
      page: 2,
      marked: false,
      createdAt: 1,
    },
  })
  await advance(1000)
  await Promise.resolve()
  card.remove()
  const deletion = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValue(deletion.promise)
  card.edit('replacement', 'red')
  const saving = card.flush()
  card.cleanup()
  deps.setMemo.mockClear()
  deletion.resolve('failed')
  await saving
  expect(deps.setMemo).not.toHaveBeenCalled()
  expect(deps.write).not.toHaveBeenCalled()
})

test('F48-AC74: Given a pending save, when it settles then the card opens with the saved memo and color', async () => {
  const { deps, advance, card } = fixture()
  const save = Promise.withResolvers<void>()
  deps.settled.mockReturnValue(save.promise)
  await advance(1000)
  card.refresh()
  await advance(1000)
  expect(deps.settled).toHaveBeenCalledOnce()
  expect(deps.open()).toBe(false)
  expect(deps.load).not.toHaveBeenCalled()
  deps.load.mockResolvedValue({
    kind: 'loaded',
    note: {
      id: 'new',
      page: 2,
      note: 'latest',
      color: 'red',
      marked: false,
      createdAt: 1,
    },
  })
  save.resolve()
  await vi.waitFor(() =>
    expect(deps.setMemo).toHaveBeenLastCalledWith('latest'),
  )
  expect(deps.open()).toBe(true)
  expect(deps.setColor).toHaveBeenLastCalledWith('red')
  expect(deps.load).toHaveBeenCalledOnce()
})

test.each(['leave', 'return', 'cleanup', 'reopened dialog'])(
  'F48-AC74: Given a pending save, when interrupted by %s then the old wait cannot open the card',
  async (reason) => {
    const { deps, advance, card, page } = fixture()
    const save = Promise.withResolvers<void>()
    deps.settled.mockReturnValueOnce(save.promise)
    await advance(1000)
    if (reason === 'cleanup') card.cleanup()
    else if (reason === 'reopened dialog') deps.dialogOpen.mockReturnValue(true)
    else {
      page.currentSlide = '/talk'
      card.refresh()
      if (reason === 'return') {
        page.currentSlide = '/talk/2'
        card.refresh()
      }
    }
    save.resolve()
    await save.promise
    expect(deps.markOpen).not.toHaveBeenCalledWith(true)
    expect(deps.load).not.toHaveBeenCalled()
    if (reason === 'reopened dialog' || reason === 'return') {
      deps.dialogOpen.mockReturnValue(false)
      card.refresh()
      await advance(1000)
      expect(deps.open()).toBe(true)
      expect(deps.load).toHaveBeenCalledOnce()
    }
  },
)
