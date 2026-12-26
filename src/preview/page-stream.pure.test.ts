import { expect, test, vi } from 'vitest'
import { pageScript } from '../pages/script'
import { TRANSLATION_REJECTED } from '../pages/translation'

const origin = 'https://viewer.example'

function frame(loading = false, marp = false) {
  class Section {
    dataset = { slideKey: 'sky' }
    isConnected = true
    matches = () => true
    closest = () => null
    namespaceURI = 'http://www.w3.org/1999/xhtml'
    nodes = [' 空 ', '海'].map((data) => ({
      data,
      isConnected: true,
      parentElement: this,
    }))
  }
  const entry = { root: new Section(), index: 0, key: 'sky' }
  const canvas = { contains: (root: Section) => root === entry.root }
  const location = { search: '?slide=1', hash: '' }
  const parent = { postMessage: vi.fn() }
  const handlers = new Map<string, (event?: unknown) => void>()
  const listen = handlers.set.bind(handlers)
  const append = vi.fn()
  const remove = vi.fn()
  const document = {
    readyState: loading ? 'loading' : 'complete',
    documentElement: { append, style: { getPropertyValue: () => '' } },
    createElement: () => ({ setAttribute() {}, remove }),
    getElementById: () => canvas,
    querySelector: () => null,
    querySelectorAll: (selector: string) =>
      marp && selector === 'svg[data-marpit-svg]' ? [entry.root] : [],
    addEventListener: listen,
    createTreeWalker(root: Section) {
      const nodes = [...root.nodes]
      return { nextNode: () => nodes.shift() }
    },
  }
  const scope = {
    parent,
    top: parent,
    location,
    document,
    history: {},
    window: marp ? {} : { __peithoShadowRoots: [entry] },
    addEventListener: listen,
    HTMLElement: Section,
    NodeFilter: { SHOW_TEXT: 4 },
    requestAnimationFrame: () => 0,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    fetch: async () => ({ ok: false }),
    setTimeout: vi.fn(),
    clearTimeout: vi.fn(),
  }
  const run = new Function(...Object.keys(scope), pageScript(origin))
  run(...Object.values(scope))
  const fire = (name: string) => handlers.get(name)!()
  const send = (data: object) =>
    handlers.get('message')!({ source: parent, origin, data })
  const ask = (id: string, marked = true) =>
    send({
      type: 'slide:text-request',
      id,
      ...(marked ? { originalFirst: true } : {}),
    })
  const apply = (id: string, texts = ['Sky', 'Sea']) =>
    send({ type: 'slide:translation', id, texts })
  const rebuild = () => {
    entry.root.isConnected = false
    entry.root = new Section()
    fire('peitho:shadow-mounted')
  }
  parent.postMessage.mockClear()
  return {
    ask,
    apply,
    send,
    rebuild,
    entry,
    append,
    remove,
    location,
    fire,
    document,
    post: parent.postMessage,
    values: () => entry.root.nodes.map((node) => node.data),
  }
}

test.each([true, false])(
  'F50-AC191 F50-AC192: Given originalFirst is %s, When a translated page turns, Then only the legacy request masks text',
  (marked) => {
    const f = frame()
    f.ask('a', marked)
    f.apply('a')
    expect(f.values()).toEqual([' Sky ', 'Sea'])
    expect(f.post).toHaveBeenLastCalledWith(
      { type: 'slide:translated', id: 'a' },
      origin,
    )
    f.location.search = '?slide=2'
    f.fire('popstate')
    expect(f.append).toHaveBeenCalledTimes(marked ? 0 : 1)
    f.ask('b')
    expect(f.remove).toHaveBeenCalledTimes(marked ? 0 : 1)
  },
)

test('Given a legacy page turn, When another unmarked request arrives, Then the mask stays until release', () => {
  const f = frame()
  f.ask('a', false)
  f.apply('a')
  f.location.search = '?slide=2'
  f.entry.index = 1
  f.fire('popstate')
  expect(f.append).toHaveBeenCalledOnce()
  f.ask('b', false)
  expect(f.remove).not.toHaveBeenCalled()
  f.send({ type: 'slide:translation-release' })
  expect(f.remove).toHaveBeenCalledOnce()
})

test('Given a marked page followed by a legacy request, When the page turns, Then neither a malformed flag nor a marked prefetch clears the mask', () => {
  const f = frame()
  f.ask('a')
  f.apply('a')
  f.ask('b', false)
  f.apply('b')
  f.location.search = '?slide=2'
  f.fire('popstate')
  expect(f.append).toHaveBeenCalledOnce()
  const request = { type: 'slide:text-request', id: 'c' }
  f.send({ ...request, originalFirst: 'true' })
  f.send({ ...request, id: 'd', originalFirst: true, page: 3 })
  expect(f.remove).not.toHaveBeenCalled()
})

test.each([
  'text',
  'order',
  'extra',
  'missing',
  'canvas',
  'detached root',
  'identity',
  'disconnected',
  'count',
  'key',
  'page',
])(
  'F50-AC192 F50-AC196: Given a mismatch (%s), When the marked translation arrives, Then no fragment changes and the same ID is rejected once',
  (change) => {
    const f = frame()
    f.ask('a')
    const { nodes } = f.entry.root
    if (change === 'text') nodes[1].data = '山'
    if (change === 'order') nodes.reverse()
    if (change === 'extra') nodes.push({ ...nodes[1] })
    if (change === 'missing') nodes.pop()
    if (change === 'canvas') {
      const replacement = { ...f.document.getElementById() }
      f.document.getElementById = () => replacement
    }
    if (change === 'detached root') f.entry.root.isConnected = false
    if (change === 'identity') nodes[1] = { ...nodes[1] }
    if (change === 'disconnected') nodes[1].isConnected = false
    if (change === 'key') f.entry.key = 'other'
    if (change === 'page') f.location.search = '?slide=2'
    const before = f.values()
    f.post.mockClear()
    f.apply('a', change === 'count' ? ['Sky'] : undefined)
    f.apply('a')
    expect(f.values()).toEqual(before)
    expect(f.post.mock.calls).toEqual([
      [{ type: TRANSLATION_REJECTED, id: 'a' }, origin],
    ])
  },
)

test('F50-AC196: Given the previous Marp root is still connected, When the address changes before the page report, Then the old translation is rejected', () => {
  const f = frame(false, true)
  f.ask('old')
  f.location.search = '?slide=2'
  f.apply('old')
  expect(f.values()).toEqual([' 空 ', '海'])
  expect(f.post).toHaveBeenLastCalledWith(
    { type: TRANSLATION_REJECTED, id: 'old' },
    origin,
  )
})

test('Given a marked prefetch while loading, When its page becomes current before extraction, Then the request keeps legacy write behaviour', () => {
  const f = frame(true)
  f.send({
    type: 'slide:text-request',
    id: 'ahead',
    originalFirst: true,
    page: 2,
  })
  f.location.search = '?slide=2'
  f.entry.index = 1
  f.document.readyState = 'complete'
  f.fire('DOMContentLoaded')
  f.entry.root.nodes[1].isConnected = false
  f.apply('ahead')
  expect(f.values()).toEqual([' Sky ', '海'])
})

test('F50-AC196: Given a marked request, When the reader leaves and returns to the same root, Then only a fresh ID can update it', () => {
  const f = frame()
  f.ask('old')
  f.location.search = '?slide=2'
  f.fire('popstate')
  f.location.search = '?slide=1'
  f.fire('popstate')
  f.post.mockClear()
  f.apply('old')
  expect(f.values()).toEqual([' 空 ', '海'])
  expect(f.post).not.toHaveBeenCalled()
  f.ask('new')
  f.post.mockClear()
  f.fire('peitho:shadow-mounted')
  f.apply('old')
  expect(f.post).not.toHaveBeenCalled()
  expect(f.values()).toEqual([' 空 ', '海'])
  f.apply('new')
  expect(f.values()).toEqual([' Sky ', 'Sea'])
})

test('F50-AC191: Given a marked current page, When a legacy prefetch precedes a turn, Then the new page stays unmasked', () => {
  const f = frame()
  f.ask('a')
  f.apply('a')
  f.send({ type: 'slide:text-request', id: 'ahead', page: 2 })
  f.location.search = '?slide=2'
  f.fire('popstate')
  expect(f.append).not.toHaveBeenCalled()
})

test.each([true, false])(
  'F50-AC68 F50-AC196: Given a previous peitho section, When replacement requests are marked=%s, Then superseded requests cannot resume',
  (marked) => {
    const f = frame()
    f.ask('old')
    f.post.mockClear()
    f.entry.key = 'previous'
    f.fire('peitho:shadow-mounted')
    expect(f.post).not.toHaveBeenCalled()
    f.ask('pending', marked)
    expect(f.post).not.toHaveBeenCalled()
    f.entry.key = 'sky'
    f.apply('old')
    expect(f.values()).toEqual([' 空 ', '海'])
    f.ask('new')
    f.fire('peitho:shadow-mounted')
    expect(f.post.mock.calls).toEqual([
      [
        { type: 'slide:text', id: 'new', page: 1, texts: [' 空 ', '海'] },
        origin,
      ],
    ])
  },
)

test('F50-AC68: Given a populated canvas without a matching section, When the right section mounts, Then the marked request answers with its text', () => {
  const f = frame()
  Object.assign(f.document.getElementById(), {
    firstElementChild: f.entry.root,
  })
  f.entry.key = 'previous'
  f.ask('pending')
  expect(f.post).not.toHaveBeenCalled()
  f.entry.key = 'sky'
  f.fire('peitho:shadow-mounted')
  expect(f.post.mock.calls).toEqual([
    [
      { type: 'slide:text', id: 'pending', page: 1, texts: [' 空 ', '海'] },
      origin,
    ],
  ])
})

test('F50-AC196: Given a deferred marked request, When a legacy request supersedes it, Then mounting cannot resurrect the marked request', () => {
  const f = frame()
  f.entry.key = 'previous'
  f.ask('pending')
  f.entry.key = 'sky'
  f.ask('new', false)
  f.fire('peitho:shadow-mounted')
  expect(f.post.mock.calls).toEqual([
    [{ type: 'slide:text', id: 'new', page: 1, texts: [' 空 ', '海'] }, origin],
  ])
})

test('Given an unmarked request, When the same page returns after release, Then the legacy reply still applies to its original nodes', () => {
  const f = frame()
  f.ask('a', false)
  f.location.search = '?slide=2'
  f.fire('popstate')
  f.location.search = '?slide=1'
  f.fire('popstate')
  f.send({ type: 'slide:translation-release' })
  f.apply('a')
  expect(f.values()).toEqual([' Sky ', 'Sea'])
})

test.each(['slide:original', 'slide:translation-release'])(
  'Given a deferred legacy request, When %s arrives during loading, Then the text reply is preserved',
  (type) => {
    const f = frame(true)
    f.ask('old', false)
    f.send({ type })
    f.document.readyState = 'complete'
    f.fire('DOMContentLoaded')
    expect(f.post).toHaveBeenCalledWith(
      { type: 'slide:text', id: 'old', page: 1, texts: [' 空 ', '海'] },
      origin,
    )
  },
)

test.each(['slide:original', 'slide:translation-release'])(
  'F50-AC196: Given a deferred marked request, When %s arrives before loading ends, Then the old request cannot resume',
  (type) => {
    const f = frame(true)
    f.ask('old')
    f.send({ type })
    f.document.readyState = 'complete'
    f.fire('DOMContentLoaded')
    f.apply('old')
    expect(f.post).not.toHaveBeenCalled()
    expect(f.values()).toEqual([' 空 ', '海'])
  },
)

test('Given an unmarked request, When a node disconnects, Then the legacy script still updates the connected node', () => {
  const f = frame()
  f.ask('a', false)
  f.entry.root.nodes[1].isConnected = false
  f.apply('a')
  expect(f.values()).toEqual([' Sky ', '海'])
})

test('F50-AC68: Given an unmarked peitho request, When the section is replaced, Then the old reply is ignored without a new page notification', () => {
  const f = frame()
  f.ask('old', false)
  for (const node of f.entry.root.nodes) node.isConnected = false
  f.post.mockClear()
  f.rebuild()
  f.apply('old')
  expect(f.values()).toEqual([' 空 ', '海'])
  expect(f.post).not.toHaveBeenCalled()
})

test('F50-AC191 F50-AC196: Given a loading peitho page, When its root is rebuilt, Then only an answered root triggers a new request and late translations are ignored', () => {
  const f = frame(true)
  f.ask('a')
  f.rebuild()
  expect(f.post).not.toHaveBeenCalled()
  f.document.readyState = 'complete'
  f.fire('DOMContentLoaded')
  expect(f.post).toHaveBeenCalledWith(
    { type: 'slide:text', page: 1, id: 'a', texts: [' 空 ', '海'] },
    origin,
  )
  f.post.mockClear()
  f.rebuild()
  f.fire('peitho:shadow-mounted')
  f.apply('a')
  expect(f.post.mock.calls).toEqual([[{ type: 'slide:page', page: 1 }, origin]])
  expect(f.values()).toEqual([' 空 ', '海'])
  f.ask('b')
  f.send({ type: 'slide:translation-release' })
  f.apply('b')
  expect(f.values()).toEqual([' 空 ', '海'])
  f.ask('c')
  f.apply('c')
  expect(f.values()).toEqual([' Sky ', 'Sea'])
})
