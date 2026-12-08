import { afterEach, expect, test, vi } from 'vitest'
import { createViewerNoteSession } from './viewer-note-controller'
import { writeCardMemo } from './end-card-client'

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

test('Given a note that was peeled elsewhere, when the memo changes again, then a new note is stuck', async () => {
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

test('Given a memo over 1000 characters, when flushing, then nothing is sent and the reader is told it is too long', async () => {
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
  session.edit({ note: 'あ'.repeat(1001), color: 'red' })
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
