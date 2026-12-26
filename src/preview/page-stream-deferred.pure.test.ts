import { expect, test, vi } from 'vitest'
import { pageScript } from '../pages/script'

const origin = 'https://viewer.example'

function frame(loading: boolean) {
  class Section {
    dataset = { slideKey: 'slide' }
    isConnected = true
    matches = () => true
    closest = () => null
    namespaceURI = 'http://www.w3.org/1999/xhtml'
  }
  const roots: { root: Section; index: number; key: string }[] = []
  const canvas = { contains: (root: Section) => roots[0]?.root === root }
  const location = { search: '?slide=1', hash: '' }
  const parent = { postMessage: vi.fn() }
  const handlers = new Map<string, (event?: unknown) => void>()
  const listen = handlers.set.bind(handlers)
  const node = { data: '空', isConnected: true, parentElement: new Section() }
  const document = {
    readyState: loading ? 'loading' : 'complete',
    documentElement: { style: { getPropertyValue: () => '' } },
    getElementById: () => canvas,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: listen,
    createTreeWalker() {
      const nodes = [node]
      return { nextNode: () => nodes.shift() }
    },
  }
  const scope = {
    parent,
    top: parent,
    location,
    document,
    history: {},
    window: { __peithoShadowRoots: roots },
    addEventListener: listen,
    HTMLElement: Section,
    NodeFilter: { SHOW_TEXT: 4 },
    requestAnimationFrame: () => 0,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    fetch: async () => ({ ok: false }),
    clearTimeout: vi.fn(),
  }
  const run = new Function(...Object.keys(scope), pageScript(origin))
  run(...Object.values(scope))
  const send = (data: object) =>
    handlers.get('message')!({ source: parent, origin, data })
  const post = parent.postMessage
  post.mockClear()
  return {
    post,
    node,
    ask(id: string, marked = true) {
      send({
        type: 'slide:text-request',
        id,
        ...(marked ? { originalFirst: true } : {}),
      })
    },
    apply(id: string) {
      send({ type: 'slide:translation', id, texts: ['Sky'] })
    },
    move(page: number, notify = true) {
      location.search = '?slide=' + page
      if (notify) handlers.get('popstate')!()
    },
    mount(page: number) {
      roots.push({ root: node.parentElement, index: page - 1, key: 'slide' })
      document.readyState = 'complete'
      handlers.get(loading ? 'DOMContentLoaded' : 'peitho:shadow-mounted')!()
    },
  }
}

test.each([
  { loading: true, back: false },
  { loading: false, back: false },
  { loading: true, back: true },
  { loading: false, back: true },
])(
  'F50-AC68 F50-AC196: Given a marked request deferred during loading=$loading, When the reader leaves with return=$back, Then only a fresh ID can extract and translate',
  ({ loading, back }) => {
    const f = frame(loading)
    f.ask('old')
    expect(f.post).not.toHaveBeenCalled()
    f.move(2)
    if (back) f.move(1)
    const page = back ? 1 : 2
    f.post.mockClear()
    f.mount(page)
    f.apply('old')
    expect(f.node.data).toBe('空')
    expect(f.post).not.toHaveBeenCalled()
    f.ask('new')
    expect(f.post).toHaveBeenCalledWith(
      { type: 'slide:text', id: 'new', page, texts: ['空'] },
      origin,
    )
    f.apply('new')
    expect(f.node.data).toBe('Sky')
  },
)

test('F50-AC196: Given a deferred marked request, When the section mounts before the page change is reported, Then the old ID receives no answer', () => {
  const f = frame(false)
  f.ask('old')
  f.move(2, false)
  f.mount(2)
  f.apply('old')
  expect(f.post).not.toHaveBeenCalled()
  expect(f.node.data).toBe('空')
})

test.each([true, false])(
  'F50-AC196: Given a marked request deferred during loading=%s, When the same page is reported again, Then its original request can still translate',
  (loading) => {
    const f = frame(loading)
    f.ask('same')
    f.move(1)
    f.mount(1)
    f.apply('same')
    expect(f.node.data).toBe('Sky')
  },
)

test.each([true, false])(
  'Given a legacy request deferred during loading=%s, When the page changes, Then the original ID still receives the new page text',
  (loading) => {
    const f = frame(loading)
    f.ask('legacy', false)
    f.move(2)
    f.mount(2)
    expect(f.post).toHaveBeenCalledWith(
      { type: 'slide:text', id: 'legacy', page: 2, texts: ['空'] },
      origin,
    )
    f.apply('legacy')
    expect(f.node.data).toBe('Sky')
  },
)
