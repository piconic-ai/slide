import { deleteFixture } from './test-pending-delete'
import type { DeleteResult } from './pending-delete'
import { afterEach, expect, test, vi } from 'vitest'
import {
  createBackdropPress,
  createOpenAtPage,
  createNotePlacement,
  createStickyDialog,
  focusUnlessMoved,
  handOffToEndCard,
  putPlacement,
  createViewerNoteSession,
} from './viewer-note-controller'
import { type loadCardMemo, writeCardMemo } from './end-card-client'

afterEach(() => {
  vi.useRealTimers()
})

test.each([
  [3, undefined],
  [null, 'slides.example/talk'],
] as const)(
  'Given a fresh session on %s, when editing and closing, then only text creates and close flushes a PATCH to the same note',
  async (page, key) => {
    vi.useFakeTimers()
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({ note: { id: 'abc' } }),
    )
    const saved = vi.fn()
    const session = createViewerNoteSession(page, {
      schedule: (callback, delay) => setTimeout(callback, delay),
      cancel: (timer) => clearTimeout(timer),
      write: (action) => writeCardMemo('/notes', action, request, key),
      feedback: vi.fn(),
      login: vi.fn(),
      saved,
    })
    session.edit({ note: '', color: 'green' })
    await session.flush()
    expect(request).not.toHaveBeenCalled()
    session.edit({ note: 'x', color: 'green' })
    await vi.advanceTimersByTimeAsync(699)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledTimes(1)
    const [url, post] = request.mock.calls[0]!
    expect(url).toBe('/notes')
    expect(post?.method).toBe('POST')
    expect(JSON.parse(String(post?.body))).toEqual({
      note: 'x',
      color: 'green',
      ...(key ? { key } : { page }),
    })
    session.edit({ note: '', color: 'red' })
    await session.flush()
    expect(request).toHaveBeenLastCalledWith(
      '/api/sticky-notes/abc',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ note: '', color: 'red' }),
      }),
    )
    expect(saved).toHaveBeenCalledTimes(2)
  },
)

function failing(response: () => Response | Promise<Response>) {
  const feedback = vi.fn()
  const login = vi.fn()
  const saved = vi.fn()
  let first = true
  const request = vi.fn<typeof fetch>(async () => {
    if (first) {
      first = false
      return Response.json({ note: { id: 'abc' } })
    }
    return response()
  })
  const session = createViewerNoteSession(2, {
    schedule: () => 0,
    cancel: () => {},
    write: (action) => writeCardMemo('/notes', action, request),
    feedback,
    login,
    saved,
  })
  return { session, feedback, login, saved, request }
}

test.each([
  [401, 'login'],
  [403, 'forbidden'],
  [404, 'gone'],
  [503, 'error'],
] as const)(
  'Given a stuck note, when the next save answers %i, then the reader sees %s',
  async (status, outcome) => {
    const { session, feedback, login } = failing(
      () => new Response(null, { status }),
    )
    session.edit({ note: 'a', color: 'yellow' })
    await session.flush()
    session.edit({ note: 'ab', color: 'yellow' })
    await session.flush()
    if (outcome === 'login') {
      expect(login).toHaveBeenCalledTimes(1)
      expect(feedback).not.toHaveBeenCalledWith('error')
    } else expect(feedback).toHaveBeenLastCalledWith(outcome)
  },
)

test('Given a note that was deleted elsewhere, when the memo changes again, then a new note is stuck', async () => {
  const { session, request } = failing(() =>
    request.mock.calls.length === 2
      ? new Response(null, { status: 404 })
      : Response.json({ note: { id: 'new' } }),
  )
  session.edit({ note: 'a', color: 'yellow' })
  await session.flush()
  session.edit({ note: 'ab', color: 'yellow' })
  await session.flush()
  session.edit({ note: 'abc', color: 'yellow' })
  await session.flush()
  expect(request.mock.calls.map(([, init]) => init?.method)).toEqual([
    'POST',
    'PATCH',
    'POST',
  ])
})

test('Given a network failure, when saving the first memo, then the reader is told and nothing is marked saved', async () => {
  const feedback = vi.fn()
  const saved = vi.fn()
  const session = createViewerNoteSession(1, {
    schedule: () => 0,
    cancel: () => {},
    write: (action) =>
      writeCardMemo('/notes', action, async () => {
        throw new TypeError('offline')
      }),
    feedback,
    login: vi.fn(),
    saved,
  })
  session.edit({ note: 'a', color: 'red' })
  await session.flush()
  expect(feedback).toHaveBeenLastCalledWith('error')
  expect(saved).not.toHaveBeenCalled()
})

test('Given a memo over 300 characters, when flushing, then nothing is sent and the reader is told it is too long', async () => {
  const request = vi.fn<typeof fetch>()
  const feedback = vi.fn()
  const session = createViewerNoteSession(1, {
    schedule: () => 0,
    cancel: () => {},
    write: (action) => writeCardMemo('/notes', action, request),
    feedback,
    login: vi.fn(),
    saved: vi.fn(),
  })
  session.edit({ note: 'あ'.repeat(301), color: 'red' })
  await session.flush()
  expect(request).not.toHaveBeenCalled()
  expect(feedback).toHaveBeenLastCalledWith('tooLong')
})

test('Given a memo still saving, when waiting before the next note, then the wait ends only after its failure is reported', async () => {
  let answer: (response: Response) => void = () => {}
  const feedback = vi.fn()
  const session = createViewerNoteSession(1, {
    schedule: () => 0,
    cancel: () => {},
    write: (action) =>
      writeCardMemo('/notes', action, () => new Promise((r) => (answer = r))),
    feedback,
    login: vi.fn(),
    saved: vi.fn(),
  })
  session.edit({ note: 'a', color: 'red' })
  void session.flush()
  let done = false
  const wait = session.settled().then(() => (done = true))
  await Promise.resolve()
  expect(done).toBe(false)
  answer(new Response(null, { status: 503 }))
  await wait
  expect(feedback).toHaveBeenLastCalledWith('error')
})

test('F48-AC4: Given an existing note, when editing it, then only its ID is patched', async () => {
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ note: { id: 'existing' } }),
  )
  const session = createViewerNoteSession(
    3,
    {
      schedule: () => 0,
      cancel: () => {},
      write: (action) => writeCardMemo('/notes', action, request),
      feedback: vi.fn(),
      saved: vi.fn(),
      login: vi.fn(),
    },
    { id: 'existing', note: 'original', color: 'green' },
  )
  await session.flush()
  session.edit({ note: 'revised', color: 'green' })
  await session.flush()
  expect(request.mock.calls).toEqual([
    [
      '/api/sticky-notes/existing',
      expect.objectContaining({ method: 'PATCH', body: '{"note":"revised"}' }),
    ],
  ])
})

function dialogFixture() {
  const { store, commit } = deleteFixture()
  let open = false
  const load = vi
    .fn<(page: number | null) => ReturnType<typeof loadCardMemo>>()
    .mockResolvedValue({ kind: 'loaded', note: null })
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ note: { id: 'one' } }),
  )
  const deps = {
    deletes: () => store,
    close,
    handOff: vi.fn(() => false),
    page: () => 2,
    load,
    write: (action: Parameters<typeof writeCardMemo>[1]) =>
      writeCardMemo('/notes', action, request),
    schedule: (callback: () => void, delay: number) =>
      setTimeout(callback, delay),
    cancel: (timer: ReturnType<typeof setTimeout> | undefined) =>
      clearTimeout(timer),
    isOpen: () => open,
    showModal: () => {
      open = true
    },
    setReady: vi.fn(),
    setHasNote: vi.fn(),
    setMemo: vi.fn(),
    setColor: vi.fn(),
    setSaved: vi.fn(),
    setMessage: vi.fn(),
    focusTrigger: vi.fn(),
    focusMemo: vi.fn(),
    focusMemoUnlessMoved: vi.fn(),
    saved: vi.fn(),
    login: vi.fn(),
  }
  const dialog = createStickyDialog(deps)
  function close() {
    open = false
    dialog.closed()
  }
  return { dialog, close, deps, request, store, commit }
}

const existing = {
  id: 'existing',
  note: 'original',
  color: 'green',
  page: 2,
  createdAt: 1,
} as const

test('F48-AC4: Given a page with a note, when opened and edited, then the dialog prefills and PATCHes that note', async () => {
  const { dialog, deps, request } = dialogFixture()
  deps.load.mockResolvedValue({ kind: 'loaded', note: existing })
  await dialog.open()
  expect(deps.load).toHaveBeenCalledWith(2)
  expect(deps.setMemo).toHaveBeenLastCalledWith('original')
  expect(deps.setColor).toHaveBeenLastCalledWith('green')
  expect(deps.setReady).toHaveBeenLastCalledWith(true)
  expect(deps.focusMemoUnlessMoved).toHaveBeenCalledOnce()
  dialog.edit('revised', 'green')
  await dialog.flush()
  expect(request).toHaveBeenCalledWith(
    '/api/sticky-notes/existing',
    expect.objectContaining({ method: 'PATCH', body: '{"note":"revised"}' }),
  )
  expect(deps.saved).toHaveBeenCalledWith(2)
})

test('F48-AC71: Given an empty page, when typing pauses, then the dialog POSTs the new memo', async () => {
  vi.useFakeTimers()
  const { dialog, request, deps } = dialogFixture()
  await dialog.open()
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
  dialog.edit('first', 'red')
  await vi.advanceTimersByTimeAsync(700)
  expect(deps.setHasNote).toHaveBeenLastCalledWith(true)
  expect(request).toHaveBeenCalledWith(
    '/notes',
    expect.objectContaining({ method: 'POST' }),
  )
  expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toEqual({
    note: 'first',
    color: 'red',
    page: 2,
  })
})

test('F48-AC4: Given a failed load, when editing, then the dialog shows loadError and never writes', async () => {
  const { dialog, deps, request } = dialogFixture()
  deps.load.mockResolvedValue({ kind: 'failed' })
  await dialog.open()
  dialog.edit('unsent', 'red')
  await dialog.flush()
  expect(deps.setMessage).toHaveBeenLastCalledWith('loadError')
  expect(deps.setReady).toHaveBeenLastCalledWith(false)
  expect(request).not.toHaveBeenCalled()
})

test('F48-AC4: Given a pending load, when closed and reopened, then the stale memo cannot replace the current draft', async () => {
  const { dialog, deps, close } = dialogFixture()
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof loadCardMemo>>>()
  deps.load.mockReturnValueOnce(pending.promise)
  const first = dialog.open()
  await vi.waitFor(() => expect(deps.load).toHaveBeenCalledOnce())
  close()
  await dialog.open()
  pending.resolve({ kind: 'loaded', note: existing })
  await first
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  expect(deps.focusMemoUnlessMoved).toHaveBeenCalledOnce()
})

test('F48-AC16: Given an expired session, when loading the memo, then the reader is sent to login', async () => {
  const { dialog, deps } = dialogFixture()
  deps.load.mockResolvedValue({ kind: 'login' })
  await dialog.open()
  expect(deps.login).toHaveBeenCalledOnce()
  expect(deps.setReady).toHaveBeenLastCalledWith(false)
})

test('F48-AC71: Given a pending edit, when closing and opening again, then close flushes immediately and a failed save restores the draft', async () => {
  const { dialog, deps, close, request } = dialogFixture()
  const pending = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(pending.promise)
  await dialog.open()
  dialog.edit('pending', 'red')
  close()
  expect(request).toHaveBeenCalledOnce()
  expect(deps.isOpen()).toBe(false)
  const opening = dialog.open()
  pending.resolve(new Response(null, { status: 503 }))
  await opening
  expect(deps.load).toHaveBeenCalledOnce()
  expect(deps.isOpen()).toBe(true)
  expect(deps.setMessage).toHaveBeenLastCalledWith('error')
})

test('F48-AC43: Given the end card on screen, when the sticky button is pressed, then the end card keeps the note and no second card opens', async () => {
  const { dialog, deps } = dialogFixture()
  deps.handOff.mockReturnValue(true)
  await dialog.open()
  expect(deps.isOpen()).toBe(false)
  expect(deps.load).not.toHaveBeenCalled()
  expect(deps.setMemo).not.toHaveBeenCalled()
})

test.each([
  [true, true, true, { left: 370, top: 202 }],
  [false, true, true, null],
  [true, false, true, null],
  [true, true, false, null],
])(
  'F48-AC43, F03-AC216: Given open %s, wide %s and a slide %s, when placed, then the card goes to %j',
  (open, wide, hasStage, at) => {
    const put = vi.fn()
    createNotePlacement({
      isOpen: () => open,
      wide: () => wide,
      stage: () =>
        hasStage ? { left: 100, top: 80, width: 960, height: 540 } : undefined,
      card: () => ({ left: 0, top: 0, width: 420, height: 296 }),
      view: () => ({ width: 1280, height: 800 }),
      put,
    })()
    expect(put).toHaveBeenCalledWith(at)
  },
)

test.each([
  ['outside', 'outside', true],
  ['inside', 'outside', false],
  ['outside', 'inside', false],
  ['inside', 'inside', false],
] as const)(
  'F48-AC43: Given a press that starts %s and ends %s the card, when released, then closed is %s',
  (start, end, closed) => {
    const close = vi.fn()
    const press = createBackdropPress(
      (where: 'inside' | 'outside') => where === 'outside',
      close,
    )
    press.down(start)
    press.up(end)
    press.click(end)
    expect(close).toHaveBeenCalledTimes(closed ? 1 : 0)
  },
)

test('F48-AC43: Given a closing press, when a later click arrives without a press, then it does not close again', () => {
  const close = vi.fn()
  const press = createBackdropPress(
    (where: string) => where === 'outside',
    close,
  )
  press.down('outside')
  press.up('outside')
  press.click('outside')
  press.click('outside')
  expect(close).toHaveBeenCalledOnce()
})

test('F48-AC43, F03-AC216: Given a placement, when it is written and then cleared, then the dialog gets the centered position and loses the mark', () => {
  const style = { setProperty: vi.fn() }
  const box = { toggleAttribute: vi.fn(), style }
  putPlacement(box, { left: 1, top: 2 })
  expect(box.toggleAttribute).toHaveBeenLastCalledWith('data-placed', true)
  expect(style.setProperty.mock.calls).toEqual([
    ['--sticky-left', '1px'],
    ['--sticky-top', '2px'],
  ])
  putPlacement(box, null)
  expect(box.toggleAttribute).toHaveBeenLastCalledWith('data-placed', false)
  expect(style.setProperty).toHaveBeenCalledTimes(2)
})

test.each([
  [true, true, 1],
  [false, false, 0],
])(
  'F48-AC43: Given the end card open %s, when the sticky button is pressed, then it takes over %s',
  (open, taken, focused) => {
    const memo = { focus: vi.fn() }
    const viewer = {
      hasAttribute: (name: string) => open && name === 'data-end-card-open',
      querySelector: (selector: string) =>
        selector === '.end-card textarea:not([disabled])' ? memo : null,
    }
    expect(handOffToEndCard(viewer)).toBe(taken)
    expect(memo.focus).toHaveBeenCalledTimes(focused)
  },
)

test('F48-AC43: Given no viewer, when the sticky button is pressed, then the dialog opens itself', () => {
  expect(handOffToEndCard(undefined)).toBe(false)
})

test.each([
  ['outside the dialog', false, null, 1],
  ['on the close button', true, 'sticky-close', 1],
  ['on a color', true, 'color', 0],
])(
  'F48-AC4: Given focus %s when the memo loads, then the memo is focused %i times',
  (_, inside, name, times) => {
    const memo = { focus: vi.fn() }
    const here = name
      ? { classList: { contains: (value: string) => value === name } }
      : null
    focusUnlessMoved({ contains: () => inside }, here, memo)
    expect(memo.focus).toHaveBeenCalledTimes(times)
  },
)

test('F48-AC43: Given a press on the backdrop released on the card, when the click lands on the dialog, then it stays open', () => {
  const close = vi.fn()
  // The click of a drag goes to the common ancestor, which is the backdrop's.
  const press = createBackdropPress(
    (where: string) => where === 'outside',
    close,
  )
  press.down('outside')
  press.up('inside')
  press.click('outside')
  expect(close).not.toHaveBeenCalled()
})

test('F48-AC43: Given the end card memo still loading, when the sticky button is pressed, then the end card itself takes focus', () => {
  const card = { focus: vi.fn() }
  const viewer = {
    hasAttribute: () => true,
    querySelector: (selector: string) =>
      selector === '.end-card' ? card : null,
  }
  expect(handOffToEndCard(viewer)).toBe(true)
  expect(card.focus).toHaveBeenCalledOnce()
})

function openRequest() {
  vi.useFakeTimers()
  let page: number | null = null
  const open = vi.fn(() => page)
  const controller = createOpenAtPage({
    currentPage: () => page,
    open,
    schedule: (callback, delay) => setTimeout(callback, delay),
    cancel: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  })
  function report(next: number) {
    page = next
    controller.pageChanged()
  }
  return { ...controller, report, open }
}

test('F48-AC63: opens immediately on the reported page', () => {
  const c = openRequest()
  c.report(3)
  c.request(3)
  expect(c.open).toHaveReturnedWith(3)
  expect(vi.getTimerCount()).toBe(0)
})

test('F48-AC63: waits through other page reports and opens once on arrival', () => {
  const c = openRequest()
  c.request(12)
  c.report(4)
  vi.advanceTimersByTime(2999)
  expect(c.open).not.toHaveBeenCalled()
  c.report(12)
  c.report(12)
  expect(c.open).toHaveReturnedWith(12)
  expect(c.open).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

test('F48-AC63: a report after the timeout does not open the note', () => {
  const c = openRequest()
  c.request(12)
  vi.advanceTimersByTime(3000)
  c.report(12)
  expect(c.open).not.toHaveBeenCalled()
})

test('F48-AC63: a newer request replaces the target and starts its own timeout', () => {
  const c = openRequest()
  c.request(3)
  vi.advanceTimersByTime(2900)
  c.request(12)
  c.report(3)
  vi.advanceTimersByTime(100)
  expect(c.open).not.toHaveBeenCalled()
  c.report(12)
  expect(c.open).toHaveReturnedWith(12)
})

test('F48-AC63: disposal cancels the timeout and pending open', () => {
  const c = openRequest()
  c.request(3)
  c.dispose()
  expect(vi.getTimerCount()).toBe(0)
  c.report(3)
  expect(c.open).not.toHaveBeenCalled()
})

test.each(['undo', 'failure'] as const)(
  'removing closes and pauses the dialog, and %s refreshes its marker without reopening',
  async (outcome) => {
    const { dialog, deps, request, store, commit } = dialogFixture()
    deps.load.mockResolvedValue({ kind: 'loaded', note: existing })
    await dialog.open()
    dialog.edit('pending edit', 'red')
    dialog.remove()
    expect(deps.isOpen()).toBe(false)
    expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
    await dialog.flush()
    expect(request).not.toHaveBeenCalled()
    if (outcome === 'undo') store.undo(existing.id)
    else {
      commit.mockResolvedValue('failed')
      await store.commitNow(existing.id)
    }
    expect(request).toHaveBeenCalledWith(
      '/api/sticky-notes/existing',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ note: 'pending edit', color: 'red' }),
      }),
    )
    expect(deps.setHasNote).toHaveBeenLastCalledWith(true)
    expect(deps.isOpen()).toBe(false)
  },
)
test('opening a pending page waits for deletion before loading the empty dialog', async () => {
  const { dialog, deps, store, commit } = dialogFixture()
  const deletion = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValue(deletion.promise)
  store.remove({ id: 'old', page: 2, restore: vi.fn() })
  const opening = dialog.open()
  await Promise.resolve()
  expect(commit).toHaveBeenCalledOnce()
  expect(deps.load).not.toHaveBeenCalled()
  deletion.resolve('deleted')
  await opening
  expect(deps.setMemo).toHaveBeenLastCalledWith('')
  expect(deps.setReady).toHaveBeenLastCalledWith(true)
})

test('dialog clears saved-note actions while loading a new session and awaiting its first POST', async () => {
  const { dialog, deps, close } = dialogFixture()
  deps.load.mockResolvedValueOnce({ kind: 'loaded', note: existing })
  await dialog.open()
  close()
  const loading =
    Promise.withResolvers<Awaited<ReturnType<typeof loadCardMemo>>>()
  deps.load.mockReturnValueOnce(loading.promise)
  const opening = dialog.open()
  await vi.waitFor(() => expect(deps.load).toHaveBeenCalledTimes(2))
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
  loading.resolve({ kind: 'loaded', note: null })
  await opening
  dialog.edit('new', 'red')
  const saving = dialog.flush()
  expect(deps.setHasNote).toHaveBeenLastCalledWith(false)
  await saving
  expect(deps.setHasNote).toHaveBeenLastCalledWith(true)
})

test('Given a pending deletion, when the newly opened dialog closes before DELETE settles, then it skips loading the abandoned page', async () => {
  const { dialog, deps, store, commit, close } = dialogFixture()
  const deletion = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValue(deletion.promise)
  store.remove({ id: 'old', page: 2, restore: vi.fn() })
  const opening = dialog.open()
  await vi.waitFor(() => expect(commit).toHaveBeenCalledOnce())
  close()
  deletion.resolve('deleted')
  await opening
  expect(deps.load).not.toHaveBeenCalled()
  expect(deps.isOpen()).toBe(false)
})

test('F48-AC74: Given edits during a save, when the dialog closes then it waits through the final write', async () => {
  const { dialog, deps, close, request } = dialogFixture()
  await dialog.open()
  const first = Promise.withResolvers<Response>()
  const last = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise)
  dialog.edit('first', 'red')
  void dialog.flush()
  dialog.edit('latest', 'green')
  close()
  const done = vi.fn()
  const waiting = dialog.settled().then(done)
  first.resolve(Response.json({ note: { id: 'one' } }))
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({
    note: 'latest',
    color: 'green',
  })
  expect(done).not.toHaveBeenCalled()
  last.resolve(Response.json({ note: { id: 'one' } }))
  await waiting
  expect(deps.saved).toHaveBeenCalledTimes(2)
})

test('F48-AC74: Given a failed save after close, when the wait ends then the dialog already shows the error', async () => {
  const { dialog, deps, close, request } = dialogFixture()
  await dialog.open()
  const save = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(save.promise)
  dialog.edit('unsent', 'red')
  close()
  const waiting = dialog.settled()
  expect(deps.isOpen()).toBe(false)
  save.resolve(new Response(null, { status: 503 }))
  await waiting
  expect(deps.isOpen()).toBe(true)
  expect(deps.setMessage).toHaveBeenLastCalledWith('error')
})

test('F48-AC74: Given no session, when asked then the dialog settles before loading', async () => {
  const { dialog, deps } = dialogFixture()
  await dialog.settled()
  expect(deps.load).not.toHaveBeenCalled()
})

test('F48-AC74: Given an edited note, when closing then the wait ends with the saved memo available on reopen', async () => {
  const { dialog, deps, close, request } = dialogFixture()
  await dialog.open()
  const response = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(response.promise)
  dialog.edit('latest', 'green')
  close()
  const done = vi.fn()
  const waiting = dialog.settled().then(done)
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(done).not.toHaveBeenCalled()
  const body = JSON.parse(String(request.mock.calls[0][1]?.body))
  deps.load.mockResolvedValue({
    kind: 'loaded',
    note: { ...existing, ...body },
  })
  response.resolve(Response.json({ note: { id: existing.id } }))
  await waiting
  expect(deps.saved).toHaveBeenCalledWith(2)
  await dialog.open()
  expect(deps.setMemo).toHaveBeenLastCalledWith('latest')
  expect(deps.setColor).toHaveBeenLastCalledWith('green')
})
