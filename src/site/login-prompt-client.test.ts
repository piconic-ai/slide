import { afterEach, expect, test, vi } from 'vitest'
import { loginPromptSession } from './login-prompt-client'

afterEach(() => vi.unstubAllGlobals())

/** Exercise the mounted region's event boundary; browser tests cover native dialog behavior. */
function mounted() {
  const window = new EventTarget()
  const main = new EventTarget()
  const summary = { isConnected: true, focus: vi.fn() }
  const details = { open: true, querySelector: () => summary }
  class Link {
    href = 'https://slide.example/follows/new'
    dataset = { loginPrompt: 'follow' }
    isConnected = true
    menu = false
    focus = vi.fn()
    closest(selector: string): Link | typeof details | null {
      if (selector === 'a[data-login-prompt]') return this
      return this.menu ? details : null
    }
  }
  const link = new Link()
  const signIn = { focus: vi.fn() }
  const dialog = Object.assign(new EventTarget(), {
    open: false,
    showModal() {
      this.open = true
    },
    close() {
      this.open = false
    },
    querySelector: () => signIn,
    closest: () => main,
  })
  vi.stubGlobal('Element', Link)
  vi.stubGlobal('window', window)
  const destination = vi.fn()
  const session = loginPromptSession(
    dialog as unknown as HTMLDialogElement,
    'follow',
    '/@alice',
    destination,
  )
  function request(
    changes: Record<string, unknown> = {},
    target: object = link,
    prevented = false,
  ) {
    const event = Object.assign(
      new Event('click', { cancelable: true }),
      { button: 0 },
      changes,
    )
    Object.defineProperty(event, 'target', { get: () => target })
    if (prevented) event.preventDefault()
    main.dispatchEvent(event)
    return event
  }
  return {
    window,
    summary,
    details,
    link,
    dialog,
    signIn,
    destination,
    session,
    request,
  }
}

test.each([
  { button: 1 },
  { metaKey: true },
  { ctrlKey: true },
  { shiftKey: true },
  { altKey: true },
])(
  'Given an alternate press %j, When the reader follows a sign-in link, Then native navigation remains available',
  (options) => {
    const view = mounted()
    expect(view.request(options).defaultPrevented).toBe(false)
    expect(view.dialog.open).toBe(false)
  },
)

test('Given an unrelated event, another prompt or unsupported dialog, When a reader presses the link, Then the session leaves it alone', () => {
  const view = mounted()
  view.request({}, view.link, true)
  expect(view.request({}, {}).defaultPrevented).toBe(false)
  view.link.dataset.loginPrompt = 'mute'
  expect(view.request().defaultPrevented).toBe(false)
  view.link.dataset.loginPrompt = 'follow'
  Object.defineProperty(view.dialog, 'showModal', { value: undefined })
  expect(view.request().defaultPrevented).toBe(false)
  expect(view.destination).not.toHaveBeenCalled()
})

test('Given an open menu on a later slide, When sign-in is opened and canceled, Then the current slide is remembered and focus returns to the summary', () => {
  const view = mounted()
  view.link.menu = true
  view.link.href += '?slide=%2F%40bob%2Ftalk%2F4'
  expect(view.request().defaultPrevented).toBe(true)
  expect(view.destination).toHaveBeenCalledWith('/@bob/talk/4')
  expect(view.details.open).toBe(false)
  expect(view.dialog.open).toBe(true)
  expect(view.signIn.focus).toHaveBeenCalledOnce()
  view.request()
  expect(view.destination).toHaveBeenCalledTimes(1)
  const cancel = new Event('cancel', { cancelable: true })
  view.dialog.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true)
  expect(view.dialog.open).toBe(false)
  expect(view.summary.focus).toHaveBeenCalledOnce()
})

test('Given a plain profile link, When restored or unmounted, Then its old dialog cannot intercept presses or steal focus', () => {
  const view = mounted()
  view.request()
  expect(view.destination).toHaveBeenCalledWith('/@alice')
  view.window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: false }),
  )
  expect(view.dialog.open).toBe(true)
  view.window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  expect(view.link.focus).toHaveBeenCalledOnce()
  view.request()
  view.link.isConnected = false
  view.session.dispose()
  view.session.close()
  expect(view.link.focus).toHaveBeenCalledTimes(1)
  expect(view.dialog.open).toBe(false)
  expect(view.request().defaultPrevented).toBe(false)
})
