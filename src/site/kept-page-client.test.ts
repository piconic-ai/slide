import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  lastChange,
  mountKeptPage,
  noteFollow,
  noteWrite,
} from './kept-page-client'

class Form {
  action: unknown
  constructor(
    readonly path: string,
    readonly method = 'post',
  ) {
    this.action = `https://slide.example${path}`
  }
  getAttribute(name: 'action') {
    return { action: this.path }[name]
  }
}
/** With a field that is called "action", which takes the place of its address. */
const withActionField = (path: string) =>
  Object.assign(new Form(path), { action: { name: 'action' } })
beforeEach(() => vi.stubGlobal('HTMLFormElement', Form))
afterEach(() => vi.unstubAllGlobals())

/** The storages that have no room left. */
const full = new WeakSet<Map<string, string>>()

/** A document, with what the browser tells it when it is left and shown again. */
function open(stored = new Map<string, string>(), pathname = '/') {
  const style = { visibility: '' }
  const document = Object.assign(new EventTarget(), {
    baseURI: `https://slide.example${pathname}`,
    documentElement: { style },
  })
  const host = Object.assign(new EventTarget(), {
    document,
    location: { pathname },
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem(key: string, value: string) {
        if (full.has(stored)) throw new Error('QuotaExceededError')
        stored.set(key, value)
      },
      removeItem: (key: string) => stored.delete(key),
    },
  })
  const readAnew = vi.fn<() => void>()
  const window = host as unknown as Window
  const page = mountKeptPage(window, readAnew)
  const tell = (name: string, persisted: boolean) =>
    host.dispatchEvent(Object.assign(new Event(name), { persisted }))
  return {
    stored,
    style,
    host,
    window,
    /** Another page is moved in, whose answer was asked for just now. */
    moved: (mayBeKept: boolean) =>
      page.moved({ mayBeKept, readAfter: lastChange(window) }),
    movedAfter: page.moved,
    readAnew,
    leave: (persisted = true) => tell('pagehide', persisted),
    comeBack: (persisted = true) => tell('pageshow', persisted),
    send(form: Form) {
      const event = new Event('submit')
      Object.defineProperty(event, 'target', { value: form })
      document.dispatchEvent(event)
    },
  }
}

test('F53-AC12: Given a list that the browser kept, When its reader comes back and has changed nothing, Then it is shown as it was left', () => {
  const list = open()
  list.leave()
  expect(list.style.visibility).toBe('')
  list.comeBack()
  expect(list.style.visibility).toBe('')
  expect(list.readAnew).not.toHaveBeenCalled()
})

test.each([
  new Form('/mutes'),
  new Form('/blocks'),
  new Form('/my/slides/talk/delete'),
  new Form('/follows'),
  withActionField('/my/slides/talk/publication'),
])(
  'F53-AC14: Given a list that the browser kept, When its reader comes back after a form sent to $path from another page, Then nothing of it is shown and it is read anew, and the next one is not',
  (form) => {
    const list = open()
    const other = open(list.stored)
    list.leave()
    other.send(form)
    list.comeBack(false)
    expect(list.readAnew).not.toHaveBeenCalled()
    list.comeBack()
    expect(list.style.visibility).toBe('hidden')
    expect(list.readAnew).toHaveBeenCalledOnce()

    const after = open(list.stored)
    after.leave()
    after.comeBack()
    expect(after.readAnew).not.toHaveBeenCalled()
  },
)

test.each([new Form('/auth/logout'), new Form('/help', 'get')])(
  'F53-AC14: Given a list that the browser kept, When its reader comes back after $path was asked by $method, which changes no list, Then it is shown as it was left',
  (form) => {
    const list = open()
    list.leave()
    open(list.stored).send(form)
    list.comeBack()
    expect(list.readAnew).not.toHaveBeenCalled()
  },
)

test('F53-AC15: Given a document that was read as a list and shows a page which may not be kept, When it is left, Then nothing of it is there to be shown, and it is read anew', () => {
  const list = open()
  list.moved(false)
  list.leave(false)
  expect(list.style.visibility).toBe('')
  list.leave()
  expect(list.style.visibility).toBe('hidden')
  list.comeBack()
  expect(list.readAnew).toHaveBeenCalledOnce()
})

test('F53-AC14, F53-AC15: Given a document that moved on to a list after something was changed, When its reader leaves and comes back, Then that list is shown as it was left', () => {
  const list = open()
  list.moved(false)
  list.send(new Form('/mutes'))
  list.moved(true)
  list.leave()
  list.comeBack()
  expect(list.style.visibility).toBe('')
  expect(list.readAnew).not.toHaveBeenCalled()
})

test.each([
  ['/', noteFollow, 0],
  ['/link/connpass.com/event/1', noteFollow, 0],
  ['/@aki/following', noteFollow, 1],
  ['/communities', noteFollow, 1],
  ['/', noteWrite, 1],
  ['/@aki', noteWrite, 1],
])(
  'F53-AC14: Given %s as the browser kept it, When its reader comes back after %o by a script, Then it is read anew only where it may show that',
  (path, change, times) => {
    const list = open(undefined, path)
    list.leave()
    change(open(list.stored).window)
    list.comeBack()
    expect(list.readAnew).toHaveBeenCalledTimes(times)
  },
)

test('F53-AC14: Given a list whose answer was on its way while something was changed in another tab, When its reader leaves it and comes back, Then it is read anew', () => {
  const list = open()
  const readAfter = lastChange(list.window)
  noteWrite(open(list.stored).window)
  list.movedAfter({ mayBeKept: true, readAfter })
  list.leave()
  list.comeBack()
  expect(list.readAnew).toHaveBeenCalledOnce()
})

test('F53-AC14: Given a browser that lets the service leave nothing, When the reader comes back, Then the page is read anew, as nobody can tell what was changed', () => {
  const list = open()
  Object.defineProperty(list.host, 'localStorage', {
    get: () => {
      throw new Error('denied')
    },
  })
  list.send(new Form('/mutes'))
  list.leave()
  list.comeBack()
  expect(list.readAnew).toHaveBeenCalledOnce()
})

test.each([
  ['since the list was opened', false],
  ['from the beginning', true],
])(
  'F53-AC14: Given a browser whose storage has no room left %s, When the reader comes back after changing something, Then the list is read anew',
  (_, isFullAtFirst) => {
    const stored = new Map<string, string>()
    if (isFullAtFirst) full.add(stored)
    const list = open(stored)
    list.leave()
    full.add(stored)
    noteWrite(open(stored).window)
    list.comeBack()
    expect(list.style.visibility).toBe('hidden')
    expect(list.readAnew).toHaveBeenCalledOnce()
  },
)
