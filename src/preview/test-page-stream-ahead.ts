import { vi } from 'vitest'
import { pageScript } from '../pages/script'

export const origin = 'https://viewer.example'

export function frame(peitho = false) {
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
    requestAnimationFrame: () => 0,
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
  function turn(page: number) {
    location.hash = '#' + page
    fire('popstate')
  }
  return {
    send,
    replies,
    load,
    mount,
    roots,
    fetch,
    file,
    slides,
    parent,
    turn,
  }
}
