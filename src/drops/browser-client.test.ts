import { afterEach, expect, test, vi } from 'vitest'
import {
  askSession,
  getDropDestination,
  hand,
  mark,
  request,
  returned,
  signedIn,
  stash,
} from './browser-client'
import {
  isContinuing,
  NOT_CARRIED,
  STASH_CONTINUE_KEY,
  uploadPath,
} from './stash'

afterEach(() => vi.unstubAllGlobals())

test('an upload returns to its own viewer or management page on this origin only', () => {
  vi.stubGlobal('location', new URL('https://slide.example/my/slides'))
  const uploaded = {
    ok: true as const,
    slug: 'talk 1',
    viewUrl: '/@author/talk',
    manageUrl: '/my/slides/talk',
  }
  expect(getDropDestination(uploaded, { kind: 'new' })).toBe(
    'https://slide.example/@author/talk',
  )
  expect(
    getDropDestination(
      { ...uploaded, viewUrl: 'https://example.net/a' },
      { kind: 'new' },
    ),
  ).toBe('https://slide.example/my/slides/talk')
  expect(
    getDropDestination(
      { ...uploaded, viewUrl: '', manageUrl: 'http://[' },
      { kind: 'new' },
    ),
  ).toBe('/my/slides/talk%201')
  expect(
    getDropDestination(uploaded, { kind: 'version', slug: 'private deck' }),
  ).toBe('/my/slides/private%20deck')
})

test('the sign-in return token is removed from the URL and accepted only once for this tab and the selected attempt', () => {
  const fields = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    setItem: (k: string, v: string) => fields.set(k, v),
    getItem: (k: string) => fields.get(k) ?? null,
    removeItem: (k: string) => fields.delete(k),
  })
  const target = new URL(
    'https://slide.example/?lang=en&drop=token-for-this-visit#view',
  )
  vi.stubGlobal('location', target)
  const replace = vi.fn()
  vi.stubGlobal('history', { state: { page: 1 }, replaceState: replace })
  const attempt = 'attempt-for-that-file'
  mark.leave(attempt, 'token-for-this-visit')
  expect(fields.has(STASH_CONTINUE_KEY)).toBe(true)
  const token = returned()
  expect(token).toBe('token-for-this-visit')
  expect(replace).toHaveBeenCalledWith(
    { page: 1 },
    '',
    new URL('https://slide.example/?lang=en#view'),
  )
  expect(isContinuing(mark.take(), { attempt }, token, Date.now())).toBe(true)
  expect(mark.take()).toBeNull()
  vi.stubGlobal('location', new URL('https://slide.example/?lang=en'))
  expect(returned()).toBeNull()
})

test('a missing header session uses a same-origin request and an unavailable session stays unknown', async () => {
  vi.stubGlobal('window', {})
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ signedIn: true }))
    .mockResolvedValueOnce(Response.json({ signedIn: false }))
    .mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  expect(await signedIn()).toBe(true)
  expect(await askSession()).toBe(false)
  expect(await askSession()).toBeNull()
  expect(fetch).toHaveBeenCalledWith('/api/session', {
    credentials: 'same-origin',
  })
})

test('an invalid JSON upload response preserves its HTTP status for retry handling and sends the current signal', async () => {
  const controller = new AbortController()
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response('offline', { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  expect(
    await request(
      '/api/slides',
      { method: 'POST', headers: {}, body: '{}' },
      controller.signal,
    ),
  ).toEqual({ status: 503, body: null })
  expect(fetch).toHaveBeenCalledWith('/api/slides', {
    method: 'POST',
    headers: {},
    body: '{}',
    credentials: 'same-origin',
    signal: controller.signal,
  })
})

test('when private storage is inaccessible, a saved file is not offered and the caller observes that the new file could not be saved', async () => {
  const denied = Object.assign(new Error('storage denied'), {
    name: 'SecurityError',
  })
  vi.stubGlobal('indexedDB', {
    open: () => {
      throw denied
    },
  })
  expect(await stash.read()).toBeNull()
  await expect(
    stash.write({
      file: new File(['talk'], 'talk.html'),
      attempt: 'test-attempt-01234567',
      storedAt: Date.now(),
    }),
  ).rejects.toBe(denied)
  await expect(stash.clear()).resolves.toBeUndefined()
})

/** A request that succeeds in a moment. */
function succeeding(request: { onsuccess?: () => void }, then = () => {}) {
  queueMicrotask(() => {
    request.onsuccess?.()
    queueMicrotask(then)
  })
  return request
}

/** A storage that takes what is put, and may find only then that it is full. */
function storage(end: 'complete' | 'abort') {
  const close = vi.fn()
  const transaction = () => {
    const begun = Object.assign(new EventTarget(), {
      error: new DOMException('full', 'QuotaExceededError'),
      objectStore: () => ({
        transaction: begun,
        put: () => succeeding({}, () => begun.dispatchEvent(new Event(end))),
      }),
    })
    return begun
  }
  vi.stubGlobal('indexedDB', {
    open: () =>
      succeeding({ result: { transaction, close } } as {
        onsuccess?: () => void
      }),
  })
  return { close }
}

test.each(['complete', 'abort'] as const)(
  'F22-AC60: Given a storage that takes the files and ends with %s, When they are handed over, Then the page to upload is told whether they are there',
  async (end) => {
    const { close } = storage(end)
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    const kept = {
      file: new File(['talk'], 'talk.html'),
      attempt: 'test-attempt-01234567',
      storedAt: Date.now(),
    }

    await hand.over([kept.file])
    const writing = stash.write(kept)

    if (end === 'abort') {
      expect(assign).toHaveBeenCalledExactlyOnceWith(uploadPath(NOT_CARRIED))
      await expect(writing).rejects.toThrow('full')
    } else {
      expect(assign).toHaveBeenCalledOnce()
      expect(assign).not.toHaveBeenCalledWith(uploadPath(NOT_CARRIED))
      await writing
    }
    expect(close).toHaveBeenCalledTimes(2)
  },
)

test('when a browser refuses tab storage and history changes, a sign-in return cannot resume a file', () => {
  const denied = () => {
    throw new DOMException('Blocked', 'SecurityError')
  }
  vi.stubGlobal('sessionStorage', { getItem: denied, setItem: denied })
  vi.stubGlobal(
    'location',
    new URL('https://slide.example/?drop=returned-token'),
  )
  vi.stubGlobal('history', { state: {}, replaceState: denied })
  mark.leave('saved-attempt', 'returned-token')
  expect(mark.take()).toBeNull()
  expect(returned()).toBeNull()
})
