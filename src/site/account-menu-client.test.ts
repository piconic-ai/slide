import { afterEach, expect, test, vi } from 'vitest'
import {
  accountLoginPath,
  accountView,
  mountAccountMenu,
  SESSION_HINT_KEY,
} from './account-menu-client'

afterEach(() => vi.unstubAllGlobals())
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
  ['/@aki/post', '/login?to=%2F%40aki%2Fpost'],
  ['/my/communities', '/login?to=%2Fmy%2Fcommunities'],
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
  const end = vi.fn<() => Promise<unknown>>()
  class Form {
    constructor(readonly action: string) {}
    getAttribute() {
      return this.action
    }
  }
  vi.stubGlobal('HTMLFormElement', Form)
  const host = Object.assign(new EventTarget(), {
    document: new EventTarget(),
    location: { reload: vi.fn() },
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
    () => read.promise,
    show,
    end,
  )
  function submit(action: string) {
    const submit = new Event('submit', { cancelable: true })
    Object.defineProperty(submit, 'target', { value: new Form(action) })
    host.document.dispatchEvent(submit)
    return submit.defaultPrevented
  }
  return { stored, read, end, host, show, dispose, submit, event }
}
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
test('ending a session suppresses duplicate submissions and late reads, then forgets the hint and reloads the page', async () => {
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
  expect(h.host.location.reload).toHaveBeenCalledOnce()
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
  expect(h.host.location.reload).not.toHaveBeenCalled()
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
  expect(h.host.location.reload).toHaveBeenCalledOnce()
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
