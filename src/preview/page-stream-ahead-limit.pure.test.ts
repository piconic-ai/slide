import { expect, test, vi } from 'vitest'
import { pageScript } from '../pages/script'

test('F50-AC198: Given a two-page deck with a readable third root, When page one requests pages two and three, Then only page two accompanies page one', () => {
  const origin = 'https://viewer.example'
  const parent = { postMessage: vi.fn() }
  const handlers = new Map<string, (event: unknown) => void>()
  const root = (data: string) => ({
    data,
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    closest: () => null,
  })
  // Keep the reported count independent of the roots available by index.
  const slides = { length: 2, 0: root('空'), 1: root('海'), 2: root('山') }
  const scope = {
    parent,
    top: parent,
    window: {},
    history: {},
    location: { search: '', hash: '' },
    addEventListener: handlers.set.bind(handlers),
    document: {
      readyState: 'complete',
      documentElement: { style: { getPropertyValue: () => '' } },
      addEventListener: vi.fn(),
      querySelector: () => null,
      querySelectorAll: (selector: string) =>
        selector === 'svg[data-marpit-svg]' ? slides : [],
      createTreeWalker(element: ReturnType<typeof root>) {
        const nodes = [{ data: element.data, parentElement: element }]
        return { nextNode: () => nodes.shift() }
      },
    },
    NodeFilter: { SHOW_TEXT: 4 },
    requestAnimationFrame: () => 0,
    MutationObserver: class {
      observe() {}
    },
    clearTimeout: vi.fn(),
  }
  const run = new Function(...Object.keys(scope), pageScript(origin))
  run(...Object.values(scope))
  parent.postMessage.mockClear()
  handlers.get('message')!({
    source: parent,
    origin,
    data: {
      type: 'slide:text-request',
      id: 'a',
      originalFirst: true,
      basePage: 1,
      ahead: [
        { id: 'b', page: 2 },
        { id: 'c', page: 3 },
      ],
    },
  })
  expect(parent.postMessage.mock.calls).toEqual([
    [
      {
        type: 'slide:text',
        id: 'a',
        page: 1,
        texts: ['空'],
        ahead: [{ id: 'b', page: 2, texts: ['海'] }],
      },
      origin,
    ],
  ])
})
