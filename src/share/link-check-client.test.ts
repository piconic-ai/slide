import { afterEach, expect, test, vi } from 'vitest'
import { linkCheckSession } from './link-check-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The main region receives bubbled events; dialog.showModal itself is covered in three browsers. */
function setup() {
  vi.useFakeTimers()
  const focus = { activeElement: null as unknown }
  const main = new EventTarget()
  const window = new EventTarget()
  class ElementTarget extends EventTarget {
    closest = vi.fn()
  }
  const link = Object.assign(new ElementTarget(), {
    getAttribute: vi.fn(() => 'https://other.example/a'),
    rel: 'noopener nofollow ugc',
    target: '_blank',
    isConnected: true,
    focus: vi.fn(),
  })
  link.closest.mockReturnValue(link)
  const open = { focus: vi.fn() }
  const cancel = { focus: vi.fn() }
  const dialog = Object.assign(new EventTarget(), {
    closest: () => main,
    querySelector: () => open,
    open: false,
    showModal() {
      this.open = true
    },
    close() {
      this.open = false
    },
  })
  vi.stubGlobal('document', focus)
  vi.stubGlobal('Element', ElementTarget)
  vi.stubGlobal('window', window)
  const destination = vi.fn()
  const session = linkCheckSession(
    dialog as unknown as HTMLDialogElement,
    cancel as unknown as HTMLButtonElement,
    destination,
  )
  function request(extra: Record<string, unknown> = {}) {
    const event = Object.assign(new Event('click', { cancelable: true }), {
      button: 0,
      ...extra,
    })
    Object.defineProperty(event, 'target', { value: link })
    main.dispatchEvent(event)
    return event
  }
  function fire(
    target: EventTarget,
    type: string,
    fields: Record<string, unknown> = {},
  ) {
    const event = Object.assign(new Event(type, { cancelable: true }), fields)
    target.dispatchEvent(event)
    return event
  }
  return {
    main,
    link,
    window,
    open,
    cancel,
    dialog,
    focus,
    destination,
    session,
    request,
    fire,
  }
}

test('keeps modified presses native and takes only one destination until dismissal', () => {
  const e = setup()
  for (const field of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']) {
    expect(e.request({ [field]: true }).defaultPrevented).toBe(false)
  }
  expect(e.request({ button: 1 }).defaultPrevented).toBe(false)
  expect(e.request().defaultPrevented).toBe(true)
  expect(e.destination).toHaveBeenCalledWith({
    href: 'https://other.example/a',
    rel: e.link.rel,
    target: '_blank',
  })
  expect(e.cancel.focus).toHaveBeenCalledOnce()
  expect(e.request().defaultPrevented).toBe(false)
  e.focus.activeElement = e.cancel
  expect(e.fire(e.dialog, 'keydown', { key: 'Tab' }).defaultPrevented).toBe(
    true,
  )
  expect(e.open.focus).toHaveBeenCalledOnce()
  e.focus.activeElement = e.open
  e.fire(e.dialog, 'keydown', { key: 'Tab', shiftKey: true })
  expect(e.cancel.focus).toHaveBeenCalledTimes(2)
  expect(e.fire(e.dialog, 'keydown', { key: 'a' }).defaultPrevented).toBe(false)
  expect(e.fire(e.dialog, 'cancel').defaultPrevented).toBe(true)
  expect(e.link.focus).toHaveBeenCalledOnce()
  e.link.target = ''
  e.request()
  expect(e.destination).toHaveBeenLastCalledWith({
    href: 'https://other.example/a',
    rel: e.link.rel,
    target: undefined,
  })
  e.session.follow()
  expect(e.dialog.open).toBe(true)
  vi.runAllTimers()
  expect(e.dialog.open).toBe(false)
  e.session.dispose()
})

test('ignores a quick repeat, closes on a later backdrop press, and removes listeners on disposal', () => {
  const e = setup()
  e.request()
  e.fire(e.dialog, 'pointerdown')
  expect(e.fire(e.dialog, 'click', { detail: 2 }).defaultPrevented).toBe(true)
  expect(e.dialog.open).toBe(true)
  vi.advanceTimersByTime(501)
  e.fire(e.dialog, 'pointerdown')
  expect(e.fire(e.dialog, 'click', { detail: 1 }).defaultPrevented).toBe(false)
  expect(e.dialog.open).toBe(false)
  e.request()
  e.fire(e.window, 'pageshow', { persisted: false })
  expect(e.dialog.open).toBe(true)
  e.fire(e.window, 'pageshow', { persisted: true })
  expect(e.dialog.open).toBe(false)
  e.link.getAttribute.mockReturnValueOnce('')
  expect(e.request().defaultPrevented).toBe(false)
  e.request()
  e.link.isConnected = false
  e.link.focus.mockClear()
  e.session.follow()
  e.session.dispose()
  vi.runAllTimers()
  expect(e.link.focus).not.toHaveBeenCalled()
  expect(e.request().defaultPrevented).toBe(false)
  expect(e.destination).toHaveBeenLastCalledWith(null)
})
