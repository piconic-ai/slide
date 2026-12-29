import { afterEach, expect, test, vi } from 'vitest'
import { FACE_SHOWN, faceSizes, faceSrcset } from '../profile/face-size'
import { accountView, knownAccount } from './account-menu-client'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

const member = {
  signedIn: true,
  login: 'Aki',
  handle: 'aki',
  avatarUrl: '/avatars/1?v=2',
  unread: 3,
}

/** A page that is being read, of which only its account is there so far. */
async function open(kept: string | null | Error) {
  const attributes: Record<string, string> = {}
  const part = (inner: Record<string, unknown>) => ({
    setAttribute: (name: string, value: string) => (attributes[name] = value),
    querySelector: (selector: string) => inner[selector] ?? null,
  })
  const picture = {}
  const dot = { hidden: true }
  const bell = {
    ...part({ '.unread-dot': dot }),
    dataset: { unread: 'お知らせ({count})' },
  }
  const profile = { hidden: true }
  const parts: Record<string, unknown> = {
    '.avatar > span': part({ img: picture }),
    '.bell': bell,
  }
  const area = part(parts)
  let read: (() => void) | undefined
  const disconnect = vi.fn(() => (read = undefined))
  vi.stubGlobal('localStorage', {
    getItem: () => {
      if (kept instanceof Error) throw kept
      return kept
    },
  })
  const page = Object.assign(new EventTarget(), {
    querySelector: () => area,
  })
  vi.stubGlobal('document', page)
  vi.stubGlobal(
    'MutationObserver',
    class {
      disconnect = disconnect
      constructor(private readonly tell: () => void) {}
      observe() {
        read = this.tell
      }
    },
  )
  vi.stubGlobal('window', { localStorage })
  await import('./known-account-client')
  return {
    attributes,
    picture,
    /** Whether the mark is shown, and what the bell is called if not as before. */
    bell: () => [!dot.hidden, attributes['aria-label']],
    profile,
    isReading: () => read !== undefined,
    /** More of the page comes: also the last part of the account, or not yet. */
    comes(isAllThere: boolean) {
      if (isAllThere) parts['.menu-items > a'] = profile
      read?.()
    },
    ends: () => page.dispatchEvent(new Event('DOMContentLoaded')),
  }
}

test('F03-AC277: Given a browser that knows who is signed in, When all of the account is there, Then it has their letter, their picture as the component gives it, the mark of what is unread and the way to their profile, and the page is not watched any more', async () => {
  const page = await open(JSON.stringify(member))
  page.comes(false)
  expect(page.attributes).toEqual({})
  page.comes(true)
  expect(page.attributes).toEqual({
    'data-who': 'member',
    'data-letter': 'A',
    'aria-label': 'お知らせ(3)',
  })
  expect(page.picture).toEqual({
    src: member.avatarUrl,
    srcset: faceSrcset(member.avatarUrl),
  })
  // The page itself has the size that the picture is shown at.
  expect(faceSizes(FACE_SHOWN.header)).toBe('44px')
  expect(page.bell()).toEqual([true, 'お知らせ(3)'])
  expect(page.profile).toEqual({ hidden: false, href: '/@aki' })
  expect(page.isReading()).toBe(false)
})

test.each([
  ['a picture without a version', { avatarUrl: '/avatars/1' }],
  ['no picture', { avatarUrl: null }],
  ['a picture that is no address', { avatarUrl: 123 }],
  ['a picture of another site', { avatarUrl: '//evil.example/a.png' }],
  ['no handle', { handle: null }],
  ['a handle that is none', { handle: '../settings' }],
  ['nothing unread', { unread: 0 }],
  ['a count that is none', { unread: 'many' }],
  [
    'what an older service kept',
    { handle: undefined, avatarUrl: undefined, unread: undefined },
  ],
])(
  'F03-AC277: Given a member of whom the browser kept %s, When the header is there, Then it has what the component takes of that',
  async (_, kept) => {
    const told = { ...member, ...kept }
    const view = accountView(told)
    if (!view.signedIn) throw new Error('Nobody is signed in')
    const page = await open(JSON.stringify(told))
    page.comes(true)
    expect(page.attributes['data-who']).toBe('member')
    const path = view.avatarUrl
    expect(page.picture).toEqual(
      path ? { src: path, srcset: faceSrcset(path) } : {},
    )
    expect(page.bell()).toEqual(
      view.unread ? [true, 'お知らせ(3)'] : [false, undefined],
    )
    expect(page.profile).toEqual(
      view.handle
        ? { hidden: false, href: `/@${view.handle}` }
        : { hidden: true },
    )
  },
)

test.each([
  ['nothing', null],
  ['that nobody is signed in', '{"signedIn":false}'],
  ['somebody without a name', '{"signedIn":true}'],
  ['a name that is none', '{"signedIn":true,"login":7}'],
  ['something else', '"slide"'],
  ['an empty value', 'null'],
  ['what cannot be read', '{'],
])(
  'F03-AC277: Given a browser that kept %s, When the header is there, Then it is that of one who is not signed in, or of nobody yet, as the component takes it, and nothing else is told',
  async (_, kept) => {
    const page = await open(kept)
    const view = knownAccount()
    expect(page.isReading()).toBe(Boolean(view))
    page.comes(true)
    expect(page.attributes).toEqual(view ? { 'data-who': 'guest' } : {})
    expect(page.profile).toEqual({ hidden: true })
  },
)

test('F03-AC277: Given a browser that keeps nothing, When a page comes, Then it is not watched, and the component tells who it is', async () => {
  const page = await open(new Error('refused'))
  expect(knownAccount()).toBeUndefined()
  expect(page.isReading()).toBe(false)
})

test('F03-AC277: Given a page without an account, When it has been read, Then it is not watched any more', async () => {
  const page = await open(JSON.stringify(member))
  page.comes(false)
  expect(page.isReading()).toBe(true)
  page.ends()
  expect(page.isReading()).toBe(false)
})
