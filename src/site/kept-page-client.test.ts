import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mountKeptPage } from './kept-page-client'

class Form {
  action: string
  constructor(
    path: string,
    readonly method = 'post',
  ) {
    this.action = `https://slide.example${path}`
  }
}
beforeEach(() => vi.stubGlobal('HTMLFormElement', Form))
afterEach(() => vi.unstubAllGlobals())

/** A document, with what the browser tells it when it is left and shown again. */
function open(
  stored = new Map<string, string>(),
  slideSession?: Promise<unknown>,
) {
  const style = { visibility: '' }
  const document = Object.assign(new EventTarget(), {
    documentElement: { style },
  })
  const host = Object.assign(new EventTarget(), {
    document,
    slideSession,
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    },
  })
  const readAnew = vi.fn<() => void>()
  const page = mountKeptPage(host as unknown as Window, readAnew)
  const tell = (name: string, persisted: boolean) =>
    host.dispatchEvent(Object.assign(new Event(name), { persisted }))
  return {
    stored,
    style,
    host,
    page,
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

test.each(['/mutes', '/blocks', '/my/slides/talk/delete'])(
  'F53-AC14: Given a list that the browser kept, When its reader comes back after a form sent to %s from another page, Then nothing of it is shown and it is read anew, and the next one is not',
  (path) => {
    const list = open()
    const other = open(list.stored)
    list.leave()
    other.send(new Form(path))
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

test.each([
  new Form('/follows'),
  new Form('/follows/alice/release'),
  new Form('/communities/follows/release'),
  new Form('/auth/logout'),
  new Form('/help', 'get'),
])(
  'F53-AC14: Given a list that the browser kept, When its reader comes back after $action was asked by $method, which changes no list, Then it is shown as it was left',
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
  list.page.moved({ mayBeKept: false })
  list.leave(false)
  expect(list.style.visibility).toBe('')
  list.leave()
  expect(list.style.visibility).toBe('hidden')
  list.comeBack()
  expect(list.readAnew).toHaveBeenCalledOnce()
})

test.each([
  ['nobody is signed in', { signedIn: false }, 0],
  ['somebody is signed in', { signedIn: true, login: 'aki' }, 1],
  ['nothing, as it did not answer', null, 1],
])(
  'F53-AC15: Given a page that may not be kept, and a service that told its document that %s, When it is left and shown again, Then it is read anew only where it may be of one reader',
  async (_, view, times) => {
    const told = open()
    const asked = open(undefined, Promise.resolve(view))
    told.host.dispatchEvent(
      Object.assign(new Event('slide-session-read'), {
        detail: Promise.resolve(view),
      }),
    )
    await Promise.resolve()
    await Promise.resolve()
    for (const page of [told, asked]) {
      page.page.moved({ mayBeKept: false })
      page.leave()
      page.comeBack()
      expect(page.readAnew).toHaveBeenCalledTimes(times)
    }
  },
)

test('F53-AC14, F53-AC15: Given a document that moved on to a list after something was changed, When its reader leaves and comes back, Then that list is shown as it was left', () => {
  const list = open()
  list.page.moved({ mayBeKept: false })
  list.send(new Form('/mutes'))
  list.page.moved({ mayBeKept: true })
  list.leave()
  list.comeBack()
  expect(list.style.visibility).toBe('')
  expect(list.readAnew).not.toHaveBeenCalled()
})

test('Given a browser that lets the service leave nothing, When something is changed and the reader comes back, Then the page stays as it is', () => {
  const list = open()
  Object.defineProperty(list.host, 'localStorage', {
    get: () => {
      throw new Error('denied')
    },
  })
  list.send(new Form('/mutes'))
  list.leave()
  list.comeBack()
  expect(list.readAnew).not.toHaveBeenCalled()
})
