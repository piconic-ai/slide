import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test, vi } from 'vitest'
import {
  connectRelationship,
  type Relationship,
  type RelationshipView,
} from './viewer-relationship-client'

afterEach(() => vi.unstubAllGlobals())

function primaryPress(changes: Partial<MouseEvent> = {}): MouseEvent {
  return Object.assign(
    new Event('click', { cancelable: true }),
    { button: 0 },
    changes,
  ) as MouseEvent
}

function viewer(state: Relationship = 'can-follow') {
  const slide = '/@bob/talk/3'
  const root = Object.assign(new EventTarget(), {
    dataset: { currentSlide: slide },
    isConnected: true,
    contains: vi.fn(() => true),
  })
  const post = vi.fn<typeof fetch>()
  const win = Object.assign(new EventTarget(), { fetch: post })
  const assign = vi.fn()
  vi.stubGlobal('window', win)
  vi.stubGlobal('location', { href: 'https://slide.example' + slide, assign })
  const refresh = vi.fn()
  root.addEventListener('viewer-lists-changed', refresh)
  function control(kind: 'follow' | 'mute') {
    const href =
      'https://slide.example/' +
      kind +
      's/new?' +
      new URLSearchParams({ handle: 'bob', slide })
    const link = {
      href,
      dataset: {},
      focus: vi.fn(),
      closest: () => root,
    } as unknown as HTMLAnchorElement
    let visible: RelationshipView
    const connected = connectRelationship(
      link,
      { state, slide: '/outdated', pending: null },
      (next) => {
        visible = next
      },
    )!
    return {
      link,
      visible: () => visible,
      press: (event = primaryPress()) => connected.activate(event, kind, 'bob'),
      dispose: connected.dispose,
    }
  }
  return {
    root,
    win,
    assign,
    post,
    refresh,
    follow: control('follow'),
    mute: control('mute'),
  }
}

test.each([
  { button: 1 },
  { ctrlKey: true },
  { metaKey: true },
  { shiftKey: true },
  { altKey: true },
  { alreadyHandled: true },
])(
  'Given a modified or already handled activation %j, when the reader presses follow, then the native link remains in control',
  async (modifiers) => {
    const v = viewer()
    const event = primaryPress(modifiers as Partial<MouseEvent>)
    if ('alreadyHandled' in modifiers) event.preventDefault()
    await v.follow.press(event)
    expect(v.post).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe('alreadyHandled' in modifiers)
  },
)

test('Given two controls in one viewer, when the reader presses both during a follow, then only one POST is sent and both controls show the stored result', async () => {
  const v = viewer()
  const response = Promise.withResolvers<Response>()
  v.post.mockReturnValue(response.promise)
  const click = primaryPress()
  const following = v.follow.press(click)
  expect(click.defaultPrevented).toBe(true)
  await v.mute.press()
  expect(v.post).toHaveBeenCalledTimes(1)
  const [path, options] = v.post.mock.calls[0]
  expect(path).toBe('/follows')
  expect(options).toMatchObject({
    credentials: 'same-origin',
    redirect: 'manual',
    method: 'POST',
    headers: { Accept: 'application/json' },
  })
  expect(String(options?.body)).toBe('handle=bob&slide=%2F%40bob%2Ftalk%2F3')
  expect(v.mute.visible().pending).toBe('follow')
  v.root.dataset.currentSlide = '/@bob/talk/4'
  v.root.dispatchEvent(new Event('viewer-page-changed'))
  response.resolve(Response.json({ following: true }))
  await following
  expect(v.mute.visible()).toEqual({
    state: 'following',
    slide: '/@bob/talk/4',
    pending: null,
  })
  v.post.mockResolvedValue(Response.json({ following: false }))
  await v.follow.press()
  expect(v.post.mock.lastCall?.[0]).toBe('/follows/bob/release')
  expect(v.refresh).not.toHaveBeenCalled()
})

test('F53-AC14: Given the reader follows an author, when they mute and unmute, then both controls track the server state, and each change refreshes the four reader lists and those that the browser kept', async () => {
  const v = viewer('following')
  const setItem = vi.fn()
  Object.assign(v.win, { localStorage: { setItem } })
  v.post
    .mockResolvedValueOnce(Response.json({ muted: true, following: false }))
    .mockResolvedValueOnce(Response.json({ muted: false, following: true }))
  await v.mute.press()
  expect(v.follow.visible().state).toBe('muted')
  await v.mute.press()
  expect(v.post.mock.lastCall?.[0]).toBe('/mutes/bob/release')
  expect(v.follow.visible()).toMatchObject({
    state: 'following',
    followsYou: false,
  })
  expect(v.refresh).toHaveBeenCalledTimes(2)
  expect(setItem).toHaveBeenCalledTimes(2)
})

test('F21-AC72: Given a muted author who follows the reader, when the reader unmutes them, then the follow control knows that it is to follow back', async () => {
  const v = viewer('muted')
  expect(v.follow.visible().followsYou).toBeUndefined()
  v.post.mockResolvedValue(
    Response.json({ muted: false, following: false, followsYou: true }),
  )
  await v.mute.press()
  expect(v.follow.visible()).toMatchObject({
    state: 'can-follow',
    followsYou: true,
  })
})

test.each([
  [
    'HTTP 201',
    () => Response.json({ muted: true, following: false }, { status: 201 }),
  ],
  ['missing follow', () => Response.json({ muted: true })],
  ['opposite mute', () => Response.json({ muted: false, following: false })],
  [
    'contradictory follow',
    () => Response.json({ muted: true, following: true }),
  ],
  ['non-object', () => Response.json(false)],
  ['malformed JSON', () => new Response('invalid')],
])(
  'Given %s, when the reader mutes the author, then the current confirmation link opens and no state is committed',
  async (_, response) => {
    const v = viewer()
    v.post.mockResolvedValue(response())
    await v.mute.press()
    expect(v.assign).toHaveBeenCalledExactlyOnceWith(v.mute.link.href)
    await v.follow.press()
    expect(v.post).toHaveBeenCalledTimes(1)
    expect(v.follow.visible().state).toBe('can-follow')
    expect(v.refresh).not.toHaveBeenCalled()
  },
)

test.each(['pagehide', 'dispose', 'detach'] as const)(
  'Given a pending request, when %s occurs before the old response arrives, then the response cannot navigate or change the viewer',
  async (how) => {
    const v = viewer()
    const first = Promise.withResolvers<Response>()
    v.post.mockReturnValueOnce(first.promise)
    const pending = v.mute.press()
    const signal = v.post.mock.calls[0][1]?.signal
    if (how === 'pagehide') v.win.dispatchEvent(new Event('pagehide'))
    if (how === 'dispose') {
      v.follow.dispose()
      v.mute.dispose()
    }
    if (how === 'detach') v.root.contains.mockReturnValue(false)
    if (how !== 'detach') expect(signal?.aborted).toBe(true)
    first.resolve(new Response(null, { status: 500 }))
    await pending
    expect(v.assign).not.toHaveBeenCalled()
    expect(v.refresh).not.toHaveBeenCalled()
    if (how === 'pagehide') {
      v.post.mockResolvedValue(Response.json({ following: true }))
      await v.follow.press()
      expect(v.follow.visible().state).toBe('following')
    }
  },
)

test('Given the control is outside a viewer, when it renders, then its native confirmation remains available', () => {
  const orphan = { closest: () => null } as unknown as HTMLAnchorElement
  expect(
    connectRelationship(
      orphan,
      { state: 'following', slide: '/talk', pending: null },
      vi.fn(),
    ),
  ).toBeUndefined()
})

test('Given the follow endpoint answers with a redirect, when the reader follows, then the body never reaches the redirect destination and the native confirmation opens', async () => {
  const network = globalThis.fetch
  const received: string[] = []
  const server = createServer((req, res) => {
    received.push(req.url ?? '')
    if (req.url === '/follows') res.writeHead(307, { Location: '/elsewhere' })
    else res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{"following":true}')
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address() as AddressInfo
    const v = viewer()
    v.post.mockImplementation((path, options) =>
      network(
        new URL(String(path), 'http://127.0.0.1:' + address.port),
        options,
      ),
    )
    await v.follow.press()
    expect(received).toEqual(['/follows'])
    expect(v.assign).toHaveBeenCalledExactlyOnceWith(v.follow.link.href)
    expect(v.follow.visible().state).toBe('can-follow')
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
})
