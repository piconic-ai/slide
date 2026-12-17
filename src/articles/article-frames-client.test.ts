import { afterEach, expect, test, vi } from 'vitest'
import { listenForArticlePages } from './article-page-navigation-client'
import { mountArticleFrames } from './article-frames-client'

const origin = 'https://d-public.example'
const addresses: string[] = []
afterEach(() => {
  addresses.length = 0
  vi.unstubAllGlobals()
})

function box(page: string, jump = page, address = origin) {
  let attached = false
  const link = { dataset: { articleJump: jump }, getAttribute: () => 'Page' }
  const frame = {
    getAttribute: () => null,
    set src(value: string) {
      this.setAttribute('src', value)
    },
    setAttribute(name: string, value: string) {
      if (name !== 'src') return
      expect(attached).toBe(false)
      addresses.push(value)
    },
    remove: () => (attached = false),
  }
  return {
    dataset: { articleFrame: address, articleFramePage: page },
    getBoundingClientRect: () => ({ width: 420 }),
    style: { setProperty: vi.fn(), removeProperty: vi.fn() },
    ownerDocument: { createElement: () => frame },
    querySelector: (selector: string) =>
      selector === 'iframe' ? (attached ? frame : null) : link,
    firstChild: null,
    insertBefore(child: typeof frame, reference: Node | null) {
      expect(reference).toBe(this.firstChild)
      expect(child).toBe(frame)
      expect(child).toMatchObject({
        inert: true,
        tabIndex: -1,
        title: 'Page',
        referrerPolicy: 'no-referrer',
      })
      attached = true
    },
    attached: () => attached,
  }
}

test('F50-AC205, F26-AC122: Given repeated and invalid boxes, When mounted twice and disposed, Then only matching pages load once per box and all frames detach', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = vi.fn()
    },
  )
  const boxes = [
    box('1'),
    box('9999'),
    box('1'),
    box('0'),
    box('10000'),
    box('1.5'),
    box(''),
    box('3', '2'),
    box('3', '3', origin + '/'),
    box('3', '3', 'https://d-old.example'),
  ]
  const article = Object.assign(new EventTarget() as HTMLElement, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    closest: () => ({ querySelector: () => ({ src: origin + '/#4' }) }),
    querySelectorAll: () => boxes,
  })
  const stop = mountArticleFrames(article)
  const again = mountArticleFrames(article)
  expect(addresses).toEqual([origin + '/#1', origin + '/#9999', origin + '/#1'])
  again()
  expect(boxes.filter((item) => item.attached())).toHaveLength(3)
  stop()
  expect(boxes.some((item) => item.attached())).toBe(false)
})

test('F50-AC208: Given a modified or middle click, When the link opens, Then native navigation remains available', () => {
  vi.stubGlobal('window', new EventTarget())
  class Link extends EventTarget {
    dataset = { articleJump: '3' }
    closest() {
      return this
    }
  }
  vi.stubGlobal('Element', Link)
  const article = new EventTarget() as HTMLElement
  const frame = Object.assign(new EventTarget() as HTMLIFrameElement, {
    contentWindow: { postMessage: vi.fn() },
    src: origin + '/',
    dataset: {},
  })
  const stop = listenForArticlePages(article, frame)
  for (const modifier of [
    { button: 1 },
    { ctrlKey: true },
    { metaKey: true },
  ]) {
    const event = Object.assign(new Event('click', { cancelable: true }), {
      button: 0,
      ...modifier,
    })
    Object.defineProperty(event, 'target', { value: new Link() })
    expect(article.dispatchEvent(event)).toBe(true)
  }
  expect(frame.contentWindow.postMessage).not.toHaveBeenCalled()
  stop()
})
