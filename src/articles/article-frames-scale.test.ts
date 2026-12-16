import { afterEach, expect, test, vi } from 'vitest'
import { mountArticleFrames } from './article-frames-client'

const origin = 'https://d-public.example'
const property = '--article-frame-scale'

afterEach(() => {
  vi.unstubAllGlobals()
})

function box(width: number, address = origin) {
  const properties = new Map<string, string>()
  const link = { dataset: { articleJump: '3' }, getAttribute: () => 'Page 3' }
  return {
    dataset: { articleFrame: address, articleFramePage: '3' },
    style: {
      setProperty: vi.fn((key: string, value: string) =>
        properties.set(key, value),
      ),
      removeProperty: vi.fn((key: string) => properties.delete(key)),
    },
    scale: () => properties.get(property),
    getBoundingClientRect: () => ({ width }),
    querySelector: (selector: string) => (selector === 'iframe' ? null : link),
    ownerDocument: {
      createElement: () => ({
        getAttribute: () => null,
        setAttribute: vi.fn(),
        remove: vi.fn(),
      }),
    },
    insertBefore: vi.fn(),
  }
}

type Box = ReturnType<typeof box>
type Entry = { target: Box; contentRect: { width: number } }

function mount(...boxes: Box[]) {
  const observe = vi.fn()
  const disconnect = vi.fn()
  let notify: (entries: Entry[]) => void
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: typeof notify) {
        notify = callback
      }
      observe = observe
      disconnect = disconnect
    },
  )
  const article = Object.assign(new EventTarget() as HTMLElement, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    closest: () => ({ querySelector: () => ({ src: origin + '/' }) }),
    querySelectorAll: () => boxes,
  })
  const stop = mountArticleFrames(article)
  const resize = (target: Box, width: number) =>
    notify([{ target, contentRect: { width } }])
  return { observe, disconnect, resize, stop }
}

test('F26-AC122: Given two boxes, When one resizes, Then only its initial scale changes', () => {
  const first = box(420)
  const second = box(300)
  const { observe, resize, stop } = mount(first, second)
  expect(observe).toHaveBeenCalledWith(first)
  expect(observe).toHaveBeenCalledWith(second)
  expect(first.scale()).toBe(String(420 / 1280))
  resize(first, 320)
  expect(first.scale()).toBe(String(320 / 1280))
  expect(second.scale()).toBe(String(300 / 1280))
  stop()
})

test.each([0, NaN])(
  'F26-AC122: Given width %s, When mounted or resized, Then the scale stays unchanged',
  (width) => {
    const item = box(width)
    const { resize, stop } = mount(item)
    expect(item.style.setProperty).not.toHaveBeenCalled()
    resize(item, 320)
    resize(item, width)
    expect(item.scale()).toBe(String(320 / 1280))
    stop()
  },
)

test('F26-AC122: Given a mismatched origin beside a mounted frame, When stopped, Then observation ends and only the mounted scale is cleared', () => {
  const valid = box(420)
  const skipped = box(420, 'https://d-other.example')
  const { observe, disconnect, stop } = mount(valid, skipped)
  expect(observe).not.toHaveBeenCalledWith(skipped)
  expect(skipped.style.setProperty).not.toHaveBeenCalled()
  stop()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(valid.scale()).toBeUndefined()
  expect(skipped.style.removeProperty).not.toHaveBeenCalled()
})
