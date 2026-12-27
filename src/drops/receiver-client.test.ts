import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { hand, mark, stash } from './browser-client'
import { receiveDrops, type DropView } from './receiver-client'
import { continueMark, NOT_CARRIED, uploadPath } from './stash'
import { dropText } from './text'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
afterAll(() => platform.dispose())

const html = (name: string) =>
  new File(['<!doctype html><title>Talk</title><h1>Talk</h1>'], name, {
    type: 'text/html',
  })
const oldFile = html('old.html')
const latestFile = html('latest.html')
const saved = {
  file: oldFile,
  attempt: 'kept-attempt-12345678',
  storedAt: Date.now(),
}

function mount(
  keeps: boolean,
  signedIn: boolean | null = true,
  refresh = false,
) {
  const controller = new AbortController()
  const views: DropView[] = []
  const navigate = vi.fn()
  vi.stubGlobal('window', {
    slideSession: Promise.resolve(signedIn === null ? null : { signedIn }),
  })
  vi.stubGlobal('location', {
    href: TEST_ORIGIN + '/',
    origin: TEST_ORIGIN,
    assign: navigate,
  })
  const client = receiveDrops(
    'en',
    { kind: 'new' },
    keeps,
    controller.signal,
    (view) => views.push(view),
    navigate,
    refresh,
  )
  return { client, views, controller, navigate }
}

test.each(['list', 'login return'] as const)(
  'a file from the %s reaches its own private ready deployment',
  async (entrance) => {
    const restore = entrance === 'login return'
    const { client, views, navigate } = mount(restore)
    const transport = globalThis.fetch
    const calls: string[] = []
    vi.stubGlobal('fetch', (path: RequestInfo | URL, options?: RequestInit) => {
      if (typeof path !== 'string' || !path.startsWith('/api/'))
        return transport(path, options)
      const headers = new Headers(options?.headers)
      headers.set('Origin', TEST_ORIGIN)
      headers.set('Cookie', cookie)
      calls.push((options?.method ?? 'GET') + ' ' + path)
      return server.fetch(
        new Request(new URL(path, TEST_ORIGIN), { ...options, headers }),
        env,
      )
    })
    if (restore) {
      const token = 'returned-for-this-file'
      vi.stubGlobal('history', { state: {}, replaceState: vi.fn() })
      location.href = TEST_ORIGIN + '/?drop=' + token
      vi.spyOn(stash, 'read').mockResolvedValue({ ...saved, file: latestFile })
      const clear = vi.spyOn(stash, 'clear').mockResolvedValue()
      vi.spyOn(mark, 'take').mockReturnValue(
        continueMark(saved.attempt, token, Date.now()),
      )
      await client.restore(vi.fn())
      expect(clear).not.toHaveBeenCalled()
    } else {
      await client.files([latestFile])
    }
    expect(calls).toEqual([
      'POST /api/slides',
      expect.stringMatching(/^PUT \/api\/uploads\/.+\/files\//),
      expect.stringMatching(/^POST \/api\/uploads\/.+\/finalize$/),
    ])
    expect(
      await env.DB.prepare('select state from deployments').first('state'),
    ).toBe('ready')
    expect(views).toContainEqual({
      kind: 'receiving',
      file: latestFile,
      progress: { received: 1, total: 1 },
    })
    expect(navigate).toHaveBeenCalledOnce()
  },
)

test('selecting a new file while storage is being read keeps only the new file', async () => {
  const { client, views } = mount(true, false)
  const storage = Promise.withResolvers<typeof saved | null>()
  vi.spyOn(stash, 'read').mockReturnValue(storage.promise)
  const write = vi.spyOn(stash, 'write').mockResolvedValue()
  const clear = vi.spyOn(stash, 'clear').mockResolvedValue()
  const visitor = vi.fn()
  const restoring = client.restore(visitor)
  await vi.waitFor(() => expect(visitor).toHaveBeenCalledWith(false))
  await client.files([latestFile])
  storage.resolve(saved)
  await restoring
  expect(write).toHaveBeenCalledWith(
    expect.objectContaining({ file: latestFile }),
  )
  expect(views.at(-1)).toMatchObject({ kind: 'picked', file: latestFile })
  expect(clear).not.toHaveBeenCalled()
})

test('restoring a signed-out account offers the kept file, while an unrelated sign-in clears it', async () => {
  let stored: typeof saved | null = saved
  vi.spyOn(stash, 'read').mockImplementation(async (consume) => {
    const record = stored
    if (consume?.()) stored = null
    return record
  })
  vi.spyOn(mark, 'take').mockReturnValue(
    continueMark(saved.attempt, 'other-visit-token-12345', Date.now()),
  )
  const signedOut = mount(true, false)
  await signedOut.client.restore(vi.fn())
  expect(signedOut.views.at(-1)).toMatchObject({
    kind: 'picked',
    file: oldFile,
    attempt: saved.attempt,
  })
  expect(stored).toBe(saved)
  const unrelated = mount(true, true)
  await unrelated.client.restore(vi.fn())
  expect(stored).toBeNull()
  expect(unrelated.views).toEqual([])
  expect(unrelated.navigate).not.toHaveBeenCalled()
})

/** A file a guest kept, read as the storage reads it. */
function keptByGuest() {
  let stored: typeof saved | null = saved
  vi.spyOn(stash, 'read').mockImplementation(async (consume) => {
    const record = stored
    if (consume?.()) stored = null
    return record
  })
  vi.spyOn(mark, 'take').mockReturnValue(null)
  return () => stored
}

test('F22-AC11: Given a file a guest kept, When a signed-in author lets go of one that is refused on the top page, Then the kept one is not left for the next visitor', async () => {
  const stored = keptByGuest()
  const { client, views } = mount(true, true)
  vi.spyOn(hand, 'take').mockResolvedValue([new File(['%PDF'], 'talk.pdf')])

  await client.restore(vi.fn())

  await vi.waitFor(() =>
    expect(views.at(-1)).toMatchObject({
      kind: 'idle',
      refusal: { help: expect.any(Object) },
    }),
  )
  expect(stored()).toBeNull()
})

test('F22-AC60: Given a file a guest kept, When one let go on the top page is lost on the way, Then that is said, and the kept one is not offered in its place', async () => {
  const stored = keptByGuest()
  const { client, views } = mount(true, false)
  location.href = TEST_ORIGIN + uploadPath(NOT_CARRIED)
  vi.stubGlobal('history', { state: {}, replaceState: vi.fn() })
  vi.spyOn(hand, 'take').mockResolvedValue(null)

  await client.restore(vi.fn())

  expect(views).toEqual([
    {
      kind: 'idle',
      refusal: { message: dropText('en').notCarried, help: null },
    },
  ])
  expect(stored()).toBe(saved)
})

test('the session is retried before handling a drop when the visitor could not be identified', async () => {
  const { client, views, navigate } = mount(true, null)
  const fetchSession = vi
    .fn()
    .mockResolvedValue(new Response('busy', { status: 503 }))
  vi.stubGlobal('fetch', fetchSession)
  vi.spyOn(stash, 'read').mockResolvedValue(saved)
  const save = vi.spyOn(stash, 'write').mockResolvedValue()
  await client.restore(vi.fn())
  expect(views.at(-1)).toMatchObject({
    kind: 'idle',
    refusal: { message: expect.any(String) },
  })
  await client.files([latestFile])
  expect(fetchSession).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
  expect(views.at(-1)).toMatchObject({
    kind: 'idle',
    refusal: { message: expect.any(String) },
  })
})

test('storage refusal, unreadable files and unsupported selections offer recovery without navigating', async () => {
  const { client, views, navigate } = mount(true, false)
  vi.spyOn(stash, 'write').mockRejectedValue(new Error('storage unavailable'))
  await client.files([latestFile])
  expect(views.at(-1)).toMatchObject({
    kind: 'idle',
    refusal: { message: expect.any(String) },
  })
  const broken = html('broken.html')
  vi.spyOn(broken, 'arrayBuffer').mockRejectedValue(new Error('file gone'))
  await client.send(broken, saved.attempt)
  expect(views.at(-1)).toMatchObject({
    kind: 'retry',
    file: broken,
    attempt: saved.attempt,
  })
  await client.files([new File(['bad'], 'bad.exe')])
  expect(views.at(-1)).toMatchObject({
    kind: 'idle',
    refusal: { help: expect.any(Object) },
  })
  await client.files([oldFile, latestFile])
  expect(views.at(-1)).toMatchObject({
    kind: 'idle',
    refusal: { help: expect.any(Object) },
  })
  expect(navigate).not.toHaveBeenCalled()
})

test('unmounting or a second drop during file preparation cannot start a second request', async () => {
  const { client, controller, views, navigate } = mount(false)
  const bytes = Promise.withResolvers<ArrayBuffer>()
  const reading = vi
    .spyOn(oldFile, 'arrayBuffer')
    .mockReturnValue(bytes.promise)
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const first = client.files([oldFile])
  await vi.waitFor(() => expect(reading).toHaveBeenCalled())
  await client.files([latestFile])
  controller.abort()
  bytes.resolve(new ArrayBuffer(0))
  await first
  await client.files([])
  expect(fetch).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
  expect(views).toEqual([{ kind: 'receiving', file: oldFile }])
})

test('a retry after a temporarily unavailable service keeps the selected file when the author session has expired', async () => {
  const { client, views, navigate } = mount(true)
  const clear = vi.spyOn(stash, 'clear').mockResolvedValue()
  const write = vi.spyOn(stash, 'write').mockResolvedValue()
  const replies = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockImplementation((path: string, options: RequestInit) =>
      server.fetch(
        new Request(new URL(path, TEST_ORIGIN), {
          ...options,
          headers: {
            ...Object.fromEntries(new Headers(options.headers)),
            Origin: TEST_ORIGIN,
          },
        }),
        env,
      ),
    )
  vi.stubGlobal('fetch', replies)
  await client.send(latestFile, saved.attempt)
  expect(replies).toHaveBeenCalledTimes(2)
  expect(replies.mock.calls.map(([path]) => path)).toEqual([
    '/api/slides',
    '/api/slides',
  ])
  expect(clear).toHaveBeenCalledOnce()
  expect(write).toHaveBeenCalledWith(
    expect.objectContaining({ file: latestFile, attempt: saved.attempt }),
  )
  expect(views.at(-1)).toMatchObject({
    kind: 'picked',
    file: latestFile,
    attempt: saved.attempt,
  })
  expect(navigate).not.toHaveBeenCalled()
})
