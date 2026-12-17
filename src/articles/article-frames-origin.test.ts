import { afterEach, expect, test, vi } from 'vitest'
import { mountArticleFrames } from './article-frames-client'

const origin = 'https://d-x.example'
const viewer = 'https://viewer.example'
const deck = { id: 'deck', 'data-share': '', src: origin + '/#4' }

type Attributes = Record<string, string>

afterEach(() => {
  vi.unstubAllGlobals()
})

// Evaluate the conditions in the supplied selector so dropping one changes the match.
function selectIframe(selector: string, attributes: Attributes) {
  const tag = selector.match(/^\w+/)?.[0]
  const id = selector.match(/#([\w-]+)/)?.[1]
  if (tag && tag !== 'iframe') return null
  if (id && id !== attributes.id) return null
  for (const match of selector.matchAll(/(:not\()?\[([\w-]+)\]\)?/g)) {
    const [, negated, name] = match
    if (Object.hasOwn(attributes, name) === Boolean(negated)) return null
  }
  return attributes
}

function box(address = origin, page = '3', jump = page) {
  const frames: Attributes[] = []
  const link = { dataset: { articleJump: jump }, getAttribute: () => 'Page' }
  return {
    frames,
    dataset: { articleFrame: address, articleFramePage: page },
    getBoundingClientRect: () => ({
      top: 0,
      bottom: 200,
      height: 200,
      width: 420,
    }),
    style: { setProperty: vi.fn(), removeProperty: vi.fn() },
    ownerDocument: {
      createElement(tag: string) {
        expect(tag).toBe('iframe')
        const attributes: Attributes = {}
        return Object.assign(new EventTarget(), {
          remove: vi.fn(),
          attributes,
          getAttribute: (name: string) => attributes[name] ?? null,
          setAttribute(name: string, value: string) {
            attributes[name] = value
          },
        })
      },
    },
    querySelector: (selector: string) =>
      selector === 'iframe' ? (frames[0] ?? null) : link,
    firstChild: null,
    insertBefore(frame: { attributes: Attributes }) {
      frames.push(frame.attributes)
    },
  }
}

function mount(attributes: Attributes, ...boxes: ReturnType<typeof box>[]) {
  const draws: FrameRequestCallback[] = []
  const view = Object.assign(new EventTarget(), {
    innerHeight: 500,
    requestAnimationFrame: (callback: FrameRequestCallback) =>
      draws.push(callback),
  })
  vi.stubGlobal('window', view)
  class Observer {
    observe = vi.fn()
    disconnect = vi.fn()
  }
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  const main = {
    querySelector: (selector: string) => selectIframe(selector, attributes),
  }
  const article = Object.assign(new EventTarget() as HTMLElement, {
    ownerDocument: {
      location: { origin: viewer },
      defaultView: view,
      body: {},
    },
    contains: (item: unknown) => boxes.some((box) => box === item),
    closest: (selector: string) => (selector === 'main' ? main : null),
    querySelectorAll: () => boxes,
  })
  const stop = mountArticleFrames(article)
  draws.forEach((callback) => callback(0))
  stop()
  return boxes.flatMap((item) => item.frames.map((frame) => frame.src))
}

const excludedDecks: [string, Attributes][] = [
  ['no #deck', { ...deck, id: 'other' }],
  ['a launch #deck with data-origin', { ...deck, 'data-origin': origin }],
  ['a #deck without data-share', { id: 'deck', src: deck.src }],
]

test.each(excludedDecks)(
  'F26-AC122: Given %s, When the article mounts, Then no frame is inserted',
  (_, attributes) => {
    expect(mount(attributes, box())).toEqual([])
  },
)

test.each([
  ['javascript:void(0)', 'null'],
  ['blob:https://d-x.example/id', origin],
  ['https://[', origin],
  [viewer + '/#4', viewer],
])(
  'F26-AC122: Given #deck src "%s", When the article mounts, Then no frame is inserted',
  (src, address) => {
    expect(mount({ ...deck, src }, box(address))).toEqual([])
  },
)

test.each([
  'https://d-x.example:8443',
  'https://d-other.example',
  'https://D-X.example',
  origin + '/',
])(
  'F26-AC12, F26-AC122: Given a box origin "%s", When the article mounts, Then only the exact match loads its page',
  (address) => {
    expect(mount(deck, box(address), box(origin, '5'))).toEqual([
      origin + '/#5',
    ])
  },
)

test('F26-AC122: Given box page 007, When the client mounts it, Then it loads page 7 only for jump 7', () => {
  const padded = box(origin, '007')
  const canonical = box(origin, '007', '7')
  expect(mount(deck, padded, canonical)).toEqual([origin + '/#7'])
  expect(padded.frames).toEqual([])
})

test.each(['-1', ' 3', '3 ', '0x3'])(
  'F26-AC122: Given box page "%s", When the article mounts, Then no frame is inserted',
  (page) => {
    expect(mount(deck, box(origin, page, String(Number(page))))).toEqual([])
  },
)
