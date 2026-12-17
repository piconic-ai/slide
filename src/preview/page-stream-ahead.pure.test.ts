import { expect, test, vi } from 'vitest'
import { pageScript } from '../pages/script'

const origin = 'https://viewer.example'
const second = { id: 'b', page: 2 }
const third = { id: 'c', page: 3 }
const ask = {
  type: 'slide:text-request',
  id: 'a',
  originalFirst: true,
  basePage: 1,
  ahead: [second, third],
}
const current = { type: 'slide:text', id: 'a', page: 1, texts: ['空'] }

function frame(peitho = false) {
  class Root {
    namespaceURI = 'http://www.w3.org/1999/xhtml'
    dataset = { slideKey: 'key' }
    isConnected = true
    matches = () => true
    closest = () => null
    getAttribute = () => null
    readonly node
    constructor(data: string) {
      this.node = { data, isConnected: true, parentElement: this }
    }
  }
  const roots = ['空', '海', '山'].map((text) => new Root(text))
  const entries: { root: Root; key: string; index: number }[] = []
  const canvas = { contains: () => true }
  const handlers = new Map<string, (event?: unknown) => void>()
  const listen = handlers.set.bind(handlers)
  const parent = { postMessage: vi.fn() }
  const location = {
    search: peitho ? '?slide=1' : '',
    hash: '',
    origin,
    href: origin,
  }
  const document = {
    readyState: 'loading',
    documentElement: { style: { getPropertyValue: () => '' } },
    getElementById: () => canvas,
    querySelector: () => null,
    querySelectorAll: (selector: string) =>
      !peitho && selector === 'svg[data-marpit-svg]' ? roots : [],
    addEventListener: listen,
    createTreeWalker(root: Root) {
      const nodes = [root.node]
      return { nextNode: () => nodes.shift() }
    },
  }
  const slides = roots.map((_, i) => ({ index: i, key: 'key', src: `/${i}` }))
  const file = Promise.withResolvers<string>()
  const fetch = vi.fn(async (url: string | URL) => ({
    ok: true,
    json: async () => ({ slides }),
    text: () => (String(url).endsWith('/1') ? file.promise : '山'),
  }))
  const scope = {
    parent,
    top: parent,
    location,
    document,
    history: {},
    fetch,
    window: peitho ? { __peithoShadowRoots: entries } : {},
    addEventListener: listen,
    HTMLElement: Root,
    NodeFilter: { SHOW_TEXT: 4 },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    DOMParser: class {
      parseFromString(text: string) {
        return { querySelector: () => new Root(text) }
      }
    },
    clearTimeout: vi.fn(),
  }
  const run = new Function(...Object.keys(scope), pageScript(origin))
  run(...Object.values(scope))
  const fire = (name: string) => handlers.get(name)!()
  const send = (data: object, source = parent, from = origin) =>
    handlers.get('message')!({ source, origin: from, data })
  const replies = () =>
    parent.postMessage.mock.calls
      .map(([data]) => data)
      .filter((data) => data.type === 'slide:text')
  function load() {
    document.readyState = 'complete'
    fire('DOMContentLoaded')
  }
  function mount() {
    entries.push({ root: roots[0], key: 'key', index: 0 })
    fire('peitho:shadow-mounted')
  }
  return { send, replies, load, mount, roots, fetch, file, slides, parent }
}

test('F50-AC198: Given a legacy reader of the current fields, When a question carries extra fields, Then it still extracts the current page', () => {
  const { type, id, originalFirst, page } = { page: undefined, ...ask }
  const f = frame()
  f.send({ type, id, originalFirst, page })
  f.load()
  expect(f.replies()).toEqual([current])
})

test('F50-AC198: Given a loading document, When the current question includes two future pages, Then the current reply survives and no page beyond the end is read', () => {
  const f = frame()
  f.send(ask)
  expect(f.replies()).toEqual([])
  f.roots.pop()
  f.load()
  expect(f.replies()).toEqual([
    { ...current, ahead: [{ ...second, texts: ['海'] }] },
  ])
})

test('F50-AC198: Given three future pages, When the bundle arrives, Then only two join the current reply and neither owns the translation', () => {
  const f = frame()
  f.roots.push(f.roots[0])
  f.load()
  f.send({ ...ask, ahead: [...ask.ahead, { id: 'd', page: 4 }] })
  expect(f.replies()).toEqual([
    {
      ...current,
      ahead: [
        { ...second, texts: ['海'] },
        { ...third, texts: ['山'] },
      ],
    },
  ])
  for (const id of ['b', 'a'])
    f.send({ type: 'slide:translation', id, texts: ['Sky'] })
  expect(f.parent.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translated', id: 'a' },
    origin,
  )
})

test('F50-AC198: Given malformed extras, When a trusted parent asks, Then only matching distinct slots can accompany the current reply', () => {
  const f = frame()
  f.load()
  f.send(ask, { postMessage: vi.fn() })
  f.send(ask, f.parent, 'https://other.example')
  expect(f.replies()).toEqual([])
  for (const change of [
    { basePage: 2 },
    { originalFirst: false },
    { ahead: {} },
    { ahead: [third, second] },
    { ahead: [{ id: 'A', page: 2 }] },
  ]) {
    f.send({ ...ask, ...change })
    expect(f.replies().at(-1)).toEqual(current)
  }
  f.send({ ...ask, ahead: [{ id: '!', page: 2 }, third] })
  expect(f.replies().at(-1).ahead).toEqual([{ ...third, texts: ['山'] }])
  f.send({ ...ask, ahead: [second, { ...third, id: 'b' }] })
  expect(f.replies().at(-1).ahead).toEqual([{ ...second, texts: ['海'] }])
})

test('F50-AC198: Given an unavailable second page, When its extraction throws, Then the current and third pages still answer', () => {
  const f = frame()
  f.roots[1].closest = () => {
    throw new Error('missing')
  }
  f.send(ask)
  f.load()
  expect(f.replies().at(-1).ahead).toEqual([{ ...third, texts: ['山'] }])
})

test('F50-AC199: Given an empty peitho canvas, When it mounts and page two stalls, Then the current and third pages answer independently', async () => {
  const f = frame(true)
  f.send(ask)
  f.load()
  expect(f.replies()).toEqual([])
  f.mount()
  expect(f.replies()).toEqual([current])
  try {
    await expect
      .poll(() => f.replies())
      .toEqual([current, { type: 'slide:text', ...third, texts: ['山'] }])
    expect(f.fetch).toHaveBeenCalledTimes(3)
  } finally {
    f.file.resolve('海')
  }
  await expect
    .poll(() => f.replies().at(-1))
    .toEqual({
      type: 'slide:text',
      ...second,
      texts: ['海'],
    })
})

test('F50-AC199: Given a two-page peitho manifest, When a new question supersedes a slow bundle, Then no stale or out-of-range reply escapes', async () => {
  const f = frame(true)
  f.slides.pop()
  f.load()
  f.mount()
  f.send(ask)
  try {
    await expect.poll(() => f.fetch.mock.calls.length).toBe(2)
    f.send({ ...ask, id: 'next', ahead: [{ id: 'fresh', page: 2 }] })
  } finally {
    f.file.resolve('海')
  }
  await expect
    .poll(() => f.replies())
    .toEqual([
      current,
      { ...current, id: 'next' },
      { type: 'slide:text', id: 'fresh', page: 2, texts: ['海'] },
    ])
})
