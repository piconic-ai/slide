import { afterEach, expect, test, vi } from 'vitest'
import { ROWS_CAME, ROWS_LEAVE } from '../site/slide-rows'
import { observeViewerLists } from './viewer-lists-client'
import { viewerListVisibility } from './viewer-list-visibility'
import { TRANSLATED_AROUND_EVENT } from './viewer-translation-events'
import { IN_READERS_LANGUAGE } from './words-switch'

afterEach(() => vi.unstubAllGlobals())
function section() {
  let children: string[] = []
  return {
    get firstElementChild() {
      return children[0]
    },
    get childNodes() {
      return children
    },
    querySelector: (selector: string) =>
      selector === IN_READERS_LANGUAGE
        ? (children.find((child) => child.startsWith('translated')) ?? null)
        : null,
    replaceChildren(...nodes: string[]) {
      children = nodes
    },
  }
}
// Use controlled DOM boundaries for races. viewer-layout.browser.test.ts reads real response HTML.
function setup(missing?: 'page' | 'slot') {
  const slots = Array.from({ length: 4 }, section)
  const names = ['cites', 'cited-by', 'same-event', 'same-community']
  const index = (selector: string) =>
    names.findIndex((name) => selector === '[data-reader-lists="' + name + '"]')
  const page = Object.assign(new EventTarget(), {
    querySelector: (selector: string) =>
      missing === 'slot' && index(selector) === 2
        ? null
        : slots[index(selector)],
  })
  const anchor = {
    isConnected: true,
    closest: (selector: string) =>
      selector === '.viewer' && missing !== 'page' ? page : null,
  }
  const win = new EventTarget()
  vi.stubGlobal('window', win)
  let intersect: ((entries: { isIntersecting: boolean }[]) => void) | undefined
  const disconnect = vi.fn()
  const observe = vi.fn()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = observe
      disconnect = disconnect
      constructor(callback: typeof intersect) {
        intersect = callback
      }
    },
  )
  const createElement = () => {
    let values: string[]
    return {
      set innerHTML(value: string) {
        values = value.split('|')
      },
      content: {
        querySelector: (selector: string) => {
          const value = values[index(selector)]
          return value === undefined
            ? null
            : { childNodes: value ? [value] : [] }
        },
      },
    }
  }
  const document = Object.assign(new EventTarget(), { createElement })
  vi.stubGlobal('document', document)
  const load = vi.fn<() => Promise<{ html: string }>>()
  const stop = observeViewerLists(
    anchor as unknown as HTMLElement,
    viewerListVisibility(),
    load,
  )
  return {
    anchor,
    document,
    page,
    slots,
    load,
    stop,
    observe,
    disconnect,
    approach: (near: boolean) => intersect?.([{ isIntersecting: near }]),
    hide: () => win.dispatchEvent(new Event('pagehide')),
    show: (persisted: boolean) =>
      win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })),
    changed: () => page.dispatchEvent(new Event('viewer-lists-changed')),
  }
}

test('Given the reader approaches the four placeholders, then one response fills every slot, and again after a change', async () => {
  const v = setup()
  expect(v.observe).toHaveBeenCalledExactlyOnceWith(v.anchor)
  expect(v.load).not.toHaveBeenCalled()
  v.load
    .mockResolvedValueOnce({ html: 'source|reply|talk|group' })
    .mockResolvedValueOnce({ html: '||later|other' })
  v.approach(false)
  expect(v.load).not.toHaveBeenCalled()
  v.approach(true)
  await Promise.resolve()
  expect(v.slots.map((slot) => slot.firstElementChild)).toEqual([
    'source',
    'reply',
    'talk',
    'group',
  ])
  v.changed()
  expect(v.slots.every((slot) => !slot.firstElementChild)).toBe(true)
  await Promise.resolve()
  expect(v.slots.map((slot) => slot.firstElementChild)).toEqual([
    undefined,
    undefined,
    'later',
    'other',
  ])
  v.stop?.()
})

test('F53-AC22: Given lists with rows, When they come, are read again and go with their page, Then it is said while they are there', async () => {
  const v = setup()
  const said: unknown[] = []
  for (const name of [ROWS_LEAVE, ROWS_CAME])
    v.document.addEventListener(name, () =>
      said.push([name, v.slots[0]!.firstElementChild]),
    )
  v.load
    .mockResolvedValueOnce({ html: 'source|||' })
    .mockResolvedValueOnce({ html: 'later|||' })
  v.approach(true)
  await Promise.resolve()
  expect(said.splice(0)).toEqual([
    [ROWS_LEAVE, undefined],
    [ROWS_CAME, 'source'],
  ])
  v.changed()
  await Promise.resolve()
  expect(said.splice(0)).toEqual([
    [ROWS_LEAVE, 'source'],
    [ROWS_LEAVE, undefined],
    [ROWS_CAME, 'later'],
  ])
  v.hide()
  expect(said).toEqual([[ROWS_LEAVE, 'later']])
  v.stop?.()
})

test('Given a pending request at pagehide, when the page comes back from history, then only the restored response updates the screen', async () => {
  const v = setup()
  const first = Promise.withResolvers<{ html: string }>()
  v.load
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ html: '||new|' })
  v.approach(true)
  v.hide()
  v.changed()
  v.show(false)
  expect(v.load).toHaveBeenCalledTimes(1)
  v.show(true)
  await Promise.resolve()
  first.resolve({ html: 'old|old|old|old' })
  await Promise.resolve()
  expect(v.slots.map((slot) => slot.firstElementChild)).toEqual([
    undefined,
    undefined,
    'new',
    undefined,
  ])
  v.stop?.()
  expect(v.disconnect).toHaveBeenCalledOnce()
  v.changed()
  v.show(true)
  expect(v.load).toHaveBeenCalledTimes(2)
})

test.each(['page', 'slot'] as const)(
  'Given no %s for this anchor, when the component mounts, then it never loads a partial list',
  (missing) => {
    const v = setup(missing)
    expect(v.stop).toBeUndefined()
    expect(v.observe).not.toHaveBeenCalled()
  },
)

test('Given incomplete fragments or a detached anchor, when the response settles, then it cannot update any destination', async () => {
  const v = setup()
  v.load
    .mockResolvedValueOnce({ html: 'one|two' })
    .mockResolvedValueOnce({ html: 'one|two|three|four' })
  v.approach(true)
  await Promise.resolve()
  expect(v.slots.every((s) => !s.firstElementChild)).toBe(true)
  v.changed()
  v.anchor.isConnected = false
  await Promise.resolve()
  expect(v.slots.every((s) => !s.firstElementChild)).toBe(true)
  v.stop?.()
})

test('F50-AC314: Given lists of which none, and then one, has something in the language of the reader, When they are put in, Then the viewer is told only of the second, once they are there', async () => {
  const v = setup()
  const told: unknown[] = []
  v.page.addEventListener(TRANSLATED_AROUND_EVENT, () =>
    told.push(v.slots[3]!.firstElementChild),
  )
  v.load
    .mockResolvedValueOnce({ html: 'source||talk|group' })
    .mockResolvedValueOnce({ html: 'source||talk|translated group' })
  v.approach(true)
  await Promise.resolve()
  expect(v.slots[3]!.firstElementChild).toBe('group')
  expect(told).toEqual([])
  v.changed()
  await Promise.resolve()
  expect(told).toEqual(['translated group'])
})
