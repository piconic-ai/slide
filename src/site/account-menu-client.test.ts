import { afterEach, expect, test, vi } from 'vitest'
import {
  accountLoginPath,
  accountView,
  forgetFace,
  mountAccountMenu,
  readSession,
  SESSION_HINT_KEY,
} from './account-menu-client'
import { NOTED_SLIDES } from './noted-slides-client'

afterEach(() => vi.unstubAllGlobals())
const draftOf = (login: string) => ({
  of: login,
  at: Date.now() + 60_000,
  sheet: { kind: 'new', page: 3, id: 'sheet' },
  text: 'A draft',
})
const member = {
  signedIn: true,
  login: 'Aki',
  handle: 'aki',
  avatarUrl: '/avatars/1',
  unread: 3,
}
test.each([
  ['/', '/login?to=top'],
  ['/upload', '/login?to=upload'],
  ['/settings', '/login?to=settings'],
  ['/settings/export', '/login?to=%2Fsettings%2Fexport'],
  ['/@aki/post', '/login?to=%2F%40aki%2Fpost'],
  ['/my/communities', '/login?to=%2Fmy%2Fcommunities'],
  ['/my/activity', '/login?to=%2Fmy%2Factivity'],
  ['/help', '/login'],
])('a visitor at %s can sign in at %s', (path, href) =>
  expect(accountLoginPath(path)).toBe(href),
)
test('accepts stored sessions before handles and pictures, and validates optional fields before rendering', () => {
  expect(accountView({ signedIn: true, login: 'Aki' })).toEqual({
    ...member,
    handle: null,
    avatarUrl: null,
    unread: 0,
  })
  expect(
    accountView({
      ...member,
      handle: 'BAD?',
      avatarUrl: '//other.example/',
      unread: -1,
    }),
  ).toEqual({ ...member, handle: null, avatarUrl: null, unread: 0 })
  expect(accountView(member)).toEqual(member)
  for (const value of [
    null,
    4,
    'Aki',
    {},
    { signedIn: false },
    { signedIn: true, login: '' },
  ])
    expect(accountView(value)).toEqual({ signedIn: false })
})
function header(hint?: string) {
  const stored = new Map<string, string>(hint ? [[SESSION_HINT_KEY, hint]] : [])
  const read = Promise.withResolvers<unknown>()
  /** What the service says from the second question on. */
  const later: unknown[] = []
  let asked = 0
  const end = vi.fn<() => Promise<unknown>>()
  class Form {
    constructor(readonly action: string) {}
    getAttribute() {
      return this.action
    }
  }
  vi.stubGlobal('HTMLFormElement', Form)
  const host = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), {
      documentElement: { style: { visibility: '' } },
    }),
    location: { reload: vi.fn(), assign: vi.fn() },
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
    slideSession: undefined as Promise<unknown> | undefined,
  })
  const event = vi.fn()
  host.addEventListener('slide-session-read', event)
  const show = vi.fn()
  const dispose = mountAccountMenu(
    host as unknown as Window,
    async () => {
      asked += 1
      if (asked === 1 || !later.length) return read.promise
      if (later[0] instanceof Error) throw later[0]
      return later[0]
    },
    show,
    end,
  )
  function submit(action: string) {
    const submit = new Event('submit', { cancelable: true })
    Object.defineProperty(submit, 'target', { value: new Form(action) })
    host.document.dispatchEvent(submit)
    return submit.defaultPrevented
  }
  const answer = (view: unknown) => later.splice(0, 1, view)
  return { stored, read, answer, end, host, show, dispose, submit, event }
}
test.each([
  ['the picture that is kept', '/avatars/1', null],
  ['another one', '/avatars/2', '/avatars/1'],
  ['no picture', null, '/avatars/1'],
])(
  'F28-AC130: Given who is signed in and their picture, When %s does not come, Then only what did not come is not asked for by the next page',
  (_, failed, kept) => {
    const h = header(JSON.stringify(member))
    forgetFace(failed, h.host as unknown as Window)
    expect(JSON.parse(h.stored.get(SESSION_HINT_KEY)!)).toEqual({
      ...member,
      avatarUrl: kept,
    })
    h.dispose()
  },
)
test('F28-AC130: Given nobody who is known to be signed in, When a picture does not come, Then nobody is noted', () => {
  const h = header()
  forgetFace('/avatars/1', h.host as unknown as Window)
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(false)
  h.dispose()
})
test('draws a stored hint immediately, shares the current session with uploads and keeps an unchanged open menu', async () => {
  const h = header(JSON.stringify(member))
  expect(h.show).toHaveBeenCalledExactlyOnceWith(member)
  expect(h.event.mock.calls[0]![0].detail).toBe(h.host.slideSession)
  h.read.resolve(member)
  await h.host.slideSession
  expect(h.show).toHaveBeenCalledTimes(1)
  expect(JSON.parse(h.stored.get(SESSION_HINT_KEY)!)).toEqual(member)
  h.dispose()
})
test('on a refused read, keeps the previous account, and offers sign-in after a bad or missing hint', async () => {
  for (const hint of [undefined, 'bad json', JSON.stringify(member)]) {
    const h = header(hint)
    h.read.reject(new Error('offline'))
    expect(await h.host.slideSession).toBeNull()
    expect(h.show).toHaveBeenCalledExactlyOnceWith(
      hint === JSON.stringify(member) ? member : { signedIn: false },
    )
    h.dispose()
  }
})
test('F53-AC13: Given a session that ended elsewhere, When the service says so, Then what the tab knew of the notes is gone, and it stays while the reader is signed in', async () => {
  const removeItem = vi.fn()
  vi.stubGlobal('sessionStorage', { removeItem })
  const h = header(JSON.stringify(member))
  h.read.resolve(member)
  await h.host.slideSession
  expect(removeItem).not.toHaveBeenCalled()
  h.dispose()
  const ended = header(JSON.stringify(member))
  ended.read.resolve({ signedIn: false })
  await ended.host.slideSession
  expect(removeItem).toHaveBeenCalledExactlyOnceWith(NOTED_SLIDES)
  ended.dispose()
})
test('F48-AC111: Given what a reader had written, When another one is signed in, or they sign out or leave the service, Then it is gone, and not where they sign in once more', async () => {
  const kept = { 'note-draft:/talk': JSON.stringify(draftOf('Aki')) }
  const tab = (): Record<string, string> => ({ ...kept })
  let held = tab()
  const storage = () =>
    vi.stubGlobal(
      'sessionStorage',
      Object.defineProperties(held, {
        getItem: { value: (key: string) => held[key] ?? null },
        removeItem: { value: (key: string) => delete held[key] },
      }),
    )
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  const left = async (act: (h: ReturnType<typeof header>) => unknown) => {
    held = tab()
    storage()
    const h = header()
    await act(h)
    await new Promise(setImmediate)
    h.dispose()
    return Object.keys(held).length
  }
  expect(await left((h) => h.read.resolve(member))).toBe(1)
  expect(await left((h) => h.read.resolve({ signedIn: false }))).toBe(1)
  expect(await left((h) => h.submit('/login/code'))).toBe(1)
  expect(await left((h) => h.read.resolve({ ...member, login: 'Rin' }))).toBe(0)
  expect(await left((h) => h.submit('/account/delete'))).toBe(0)
  expect(
    await left((h) => {
      h.end.mockResolvedValueOnce(undefined)
      h.submit('/auth/logout')
    }),
  ).toBe(0)
})
test('F28-AC112: ending a session suppresses duplicate submissions and late reads, then forgets the hint and opens the top page', async () => {
  const h = header(JSON.stringify(member))
  const logout = Promise.withResolvers<unknown>()
  h.end.mockReturnValueOnce(logout.promise)
  expect(h.submit('/auth/logout')).toBe(true)
  expect(h.submit('/auth/logout')).toBe(true)
  expect(h.end).toHaveBeenCalledOnce()
  h.read.resolve({ signedIn: true, login: 'previous' })
  await h.host.slideSession
  expect(h.show).toHaveBeenCalledExactlyOnceWith(member)
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(true)
  logout.resolve(undefined)
  await logout.promise
  await Promise.resolve()
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(false)
  expect(h.host.location.assign).toHaveBeenCalledExactlyOnceWith('/')
  h.dispose()
})
test('a failed sign-out keeps the account and can be pressed again, disposal ignores pending reads and removes the document handler', async () => {
  const h = header(JSON.stringify(member))
  h.end
    .mockRejectedValueOnce(new Error('HTTP 429'))
    .mockRejectedValueOnce(new TypeError('offline'))
  h.submit('/auth/logout')
  await Promise.resolve()
  await Promise.resolve()
  h.submit('/auth/logout')
  await Promise.resolve()
  await Promise.resolve()
  expect(h.end).toHaveBeenCalledTimes(2)
  expect(h.host.location.assign).not.toHaveBeenCalled()
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(true)
  expect(h.submit('/account/delete')).toBe(false)
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(false)
  h.dispose()
  h.read.resolve(member)
  await h.host.slideSession
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(false)
  expect(h.submit('/auth/logout')).toBe(false)
})
test('Given a sign-out that fails, When it settles, Then the account is read again', async () => {
  const h = header(JSON.stringify(member))
  h.read.resolve(member)
  await h.host.slideSession
  const before = h.host.slideSession
  h.end.mockRejectedValueOnce(new Error('HTTP 500'))
  h.submit('/auth/logout')
  await Promise.resolve()
  await Promise.resolve()
  expect(h.host.slideSession).not.toBe(before)
  expect(await h.host.slideSession).toEqual(member)
  h.dispose()
})

test.each(['/auth/logout', '/account/delete'])(
  'Given an upload is waiting for the current reader, when %s starts, then both the previous and the next reader get no stale account',
  async (action) => {
    const h = header(JSON.stringify(member))
    const earlier = h.host.slideSession
    h.end.mockReturnValueOnce(new Promise<unknown>(() => {}))
    h.submit(action)
    h.read.resolve(member)
    expect(await earlier).toBeNull()
    expect(await h.host.slideSession).toBeNull()
    if (action === '/account/delete')
      expect(h.stored.has(SESSION_HINT_KEY)).toBe(false)
    h.dispose()
  },
)

test('Given a signed-in hint, When the session answers signed out, Then sign-in replaces the account on screen and in storage', async () => {
  const h = header(JSON.stringify(member))
  expect(h.show).toHaveBeenCalledExactlyOnceWith(member)
  const signedOut = { signedIn: false }
  h.read.resolve(signedOut)
  await h.host.slideSession
  expect(h.show).toHaveBeenLastCalledWith(signedOut)
  expect(JSON.parse(h.stored.get(SESSION_HINT_KEY)!)).toEqual(signedOut)
  h.dispose()
})

test('Given a hint with a foreign picture URL, When the header opens, Then it draws the stored account without a picture', () => {
  const h = header(
    JSON.stringify({ ...member, avatarUrl: 'https://evil.example/a.png' }),
  )
  expect(h.show).toHaveBeenCalledExactlyOnceWith({ ...member, avatarUrl: null })
  h.dispose()
})

test('Given a pending session read, When it answers after logout has finished, Then it returns no account and leaves the hint absent', async () => {
  const h = header(JSON.stringify(member))
  const pending = h.host.slideSession
  h.end.mockResolvedValueOnce(undefined)
  h.submit('/auth/logout')
  await Promise.resolve()
  expect(h.host.location.assign).toHaveBeenCalledOnce()
  h.read.resolve(member)
  expect(await pending).toBeNull()
  expect(h.stored.has(SESSION_HINT_KEY)).toBe(false)
  h.dispose()
})

test('Given a network failure during logout, When the author retries, Then the account stays visible and stored while the retry is pending', async () => {
  const hint = JSON.stringify(member)
  const h = header(hint)
  h.end
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockReturnValueOnce(Promise.withResolvers<unknown>().promise)
  h.submit('/auth/logout')
  await Promise.resolve()
  h.submit('/auth/logout')
  expect(h.end).toHaveBeenCalledTimes(2)
  expect(h.show).toHaveBeenCalledExactlyOnceWith(member)
  expect(h.stored.get(SESSION_HINT_KEY)).toBe(hint)
  h.dispose()
})

/** The browser shows a page that it kept, or one for the first time. */
const shown = (h: ReturnType<typeof header>, persisted: boolean) =>
  h.host.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))

test.each([
  ['signed in', { signedIn: false }, member],
  ['signed out', member, undefined],
  ['signed in as somebody else', member, { ...member, login: 'ren' }],
])(
  'F53-AC13: Given a page that the browser kept, When its reader comes back and has %s since, Then nothing of it is shown and it is read again at once',
  (_, then, now) => {
    const h = header(JSON.stringify(then))
    if (now) h.stored.set(SESSION_HINT_KEY, JSON.stringify(now))
    else h.stored.delete(SESSION_HINT_KEY)
    const { style } = h.host.document.documentElement
    shown(h, false)
    expect(h.host.location.reload).not.toHaveBeenCalled()
    expect(style.visibility).toBe('')
    shown(h, true)
    expect(h.host.location.reload).toHaveBeenCalledOnce()
    expect(style.visibility).toBe('hidden')
    h.dispose()
    shown(h, true)
    expect(h.host.location.reload).toHaveBeenCalledOnce()
  },
)

test.each([
  ['the same account', member, { ...member, unread: 9 }, false],
  ['nobody still', { signedIn: false }, { signedIn: false }, false],
  ['a session ended elsewhere', member, { signedIn: false }, true],
])(
  'F53-AC13: Given a page that the browser kept and a service that tells of %s, When its reader comes back, Then the page is read again only if it is not theirs any more',
  async (_, then, now, again) => {
    const h = header(JSON.stringify(then))
    h.read.resolve(then)
    await h.host.slideSession
    h.answer(now)
    shown(h, true)
    await h.host.slideSession
    await Promise.resolve()
    expect(h.host.location.reload).toHaveBeenCalledTimes(again ? 1 : 0)
    h.dispose()
  },
)

test('F53-AC11: Given a page that the browser kept and a service that does not answer, When its reader comes back, Then the page stays as it is', async () => {
  const h = header(JSON.stringify(member))
  h.answer(new Error('offline'))
  shown(h, true)
  await h.host.slideSession
  await Promise.resolve()
  expect(h.host.location.reload).not.toHaveBeenCalled()
  h.dispose()
})

test.each([
  ['the same account', member, 0],
  ['a session ended elsewhere', { signedIn: false }, 1],
])(
  'F53-AC11: Given a browser that lets the service keep nothing and a service that tells of %s, When the reader comes back to a page that the browser kept, Then the service alone decides whether it is read again',
  async (_, now, times) => {
    const h = header()
    Object.defineProperty(h.host, 'localStorage', {
      get: () => {
        throw new Error('denied')
      },
    })
    h.read.resolve(member)
    await h.host.slideSession
    h.answer(now)
    shown(h, true)
    expect(h.host.location.reload).not.toHaveBeenCalled()
    await h.host.slideSession
    await Promise.resolve()
    expect(h.host.location.reload).toHaveBeenCalledTimes(times)
    h.dispose()
  },
)

test('F53-AC13: Given a page whose service did not answer, and which was drawn for nobody, When its reader comes back, Then the page is read again', async () => {
  const h = header()
  h.read.reject(new Error('offline'))
  await h.host.slideSession
  expect(h.show).toHaveBeenCalledExactlyOnceWith({ signedIn: false })
  shown(h, true)
  expect(h.host.location.reload).toHaveBeenCalledOnce()
  h.dispose()
})

test('F53-AC13: Given a browser that was told that nobody is signed in, When its reader signs in and the service does not answer the page after that, Then the page is read again as they come back to it', async () => {
  const login = header(JSON.stringify({ signedIn: false }))
  expect(login.submit('/login/code')).toBe(false)
  login.read.resolve({ signedIn: false })
  await login.read.promise
  await login.host.slideSession
  expect(login.stored.has(SESSION_HINT_KEY)).toBe(false)
  login.dispose()

  const list = header(login.stored.get(SESSION_HINT_KEY))
  list.read.reject(new Error('offline'))
  await list.host.slideSession
  // They sign out on another page, and come back.
  list.stored.set(SESSION_HINT_KEY, JSON.stringify({ signedIn: false }))
  shown(list, true)
  expect(list.host.document.documentElement.style.visibility).toBe('hidden')
  expect(list.host.location.reload).toHaveBeenCalledOnce()
  list.dispose()
})

test('F53-AC13: Given a page that was left before the service told whose it was, When its reader comes back, Then the page is read again', () => {
  const h = header()
  shown(h, true)
  expect(h.host.document.documentElement.style.visibility).toBe('hidden')
  expect(h.host.location.reload).toHaveBeenCalledOnce()
  h.dispose()
})

test('F53-AC11: Given a page that was left before the service had answered, When its session has ended by the time the reader comes back, Then the page is read again, and the older answer changes nothing', async () => {
  const hint = JSON.stringify(member)
  const h = header(hint)
  h.answer({ signedIn: false })
  shown(h, true)
  await h.host.slideSession
  await Promise.resolve()
  expect(h.host.location.reload).toHaveBeenCalledOnce()
  const told = h.stored.get(SESSION_HINT_KEY)
  expect(JSON.parse(told!)).toEqual({ signedIn: false })
  h.read.resolve(member)
  await h.read.promise
  await Promise.resolve()
  expect(h.stored.get(SESSION_HINT_KEY)).toBe(told)
  expect(h.show).toHaveBeenLastCalledWith({ signedIn: false })
  h.dispose()
})

test('F53-AC11: Given a list of public slides and a page of one reader, When each asks for the session, Then it is a request of its own each time, and only the list says that nothing is to be written down', async () => {
  const asked = vi.fn(async () => Response.json(member))
  vi.stubGlobal('fetch', asked)
  const both = [readSession('/'), readSession('/')]
  expect(await Promise.all(both)).toEqual([member, member])
  const unkept = { cache: 'no-store', headers: { 'Cache-Control': 'no-store' } }
  const session = { credentials: 'same-origin' }
  expect(asked.mock.calls).toEqual([
    ['/api/session', { ...session, ...unkept }],
    ['/api/session', { ...session, ...unkept }],
  ])
  await readSession('/settings')
  expect(asked).toHaveBeenLastCalledWith('/api/session', session)
  asked.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await expect(readSession('/')).rejects.toThrow('429')
})
