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
