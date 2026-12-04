import { afterEach, expect, test, vi } from 'vitest'
import { mountDisclosureMenus } from './disclosure-menus-client'

class Element extends EventTarget {}
class Details extends Element {
  open = false
  summary = { focus: vi.fn(), setAttribute: vi.fn() }
  matches = () => true
  contains = (target: Node) => Object.is(target, this)
  querySelector = () => this.summary
}
class Frame extends Element {}
function scene(...menus: Details[]) {
  vi.stubGlobal('HTMLDetailsElement', Details)
  vi.stubGlobal('HTMLIFrameElement', Frame)
  vi.stubGlobal('Node', Element)
  const doc = Object.assign(new EventTarget(), {
    activeElement: new Element(),
    querySelectorAll: (selector: string) =>
      selector.endsWith('[open]') ? menus.filter((menu) => menu.open) : menus,
  })
  const host = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
  const dispose = mountDisclosureMenus(
    doc as unknown as Document,
    host as unknown as Window,
  )
  const send = (type: string, props: Record<string, unknown>) => {
    const event = new Event(type)
    for (const [key, value] of Object.entries(props))
      Object.defineProperty(event, key, { value })
    doc.dispatchEvent(event)
  }
  return { doc, host, dispose, send }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('Given a native menu opened before hydration, when another opens by keyboard, then the previous one closes and Escape returns focus', () => {
  const first = new Details()
  const next = new Details()
  first.open = true
  const view = scene(first, next)
  expect(first.summary.setAttribute).toHaveBeenCalledWith(
    'aria-expanded',
    'true',
  )
  next.open = true
  view.send('toggle', { target: next })
  expect(first.open).toBe(false)
  view.send('click', { target: next })
  view.send('keydown', { key: 'Tab' })
  expect(next.open).toBe(true)
  view.send('keydown', { key: 'Escape' })
  expect(next.open).toBe(false)
  expect(next.summary.focus).toHaveBeenCalledOnce()
  next.open = true
  view.send('click', { target: new Element() })
  expect(next.open).toBe(false)
  view.dispose()
})

test('Given a pending iframe focus change, when the document leaves or is disposed, then the old timer and listeners cannot close a later menu', () => {
  vi.useFakeTimers()
  const menu = new Details()
  const view = scene(menu)
  menu.open = true
  view.host.dispatchEvent(new Event('blur'))
  vi.runAllTimers()
  expect(menu.open).toBe(true)
  view.doc.activeElement = new Frame()
  view.host.dispatchEvent(new Event('blur'))
  view.host.dispatchEvent(new Event('pagehide'))
  vi.runAllTimers()
  expect(menu.open).toBe(true)
  view.host.dispatchEvent(new Event('blur'))
  vi.runAllTimers()
  expect(menu.open).toBe(false)
  menu.open = true
  view.host.dispatchEvent(new Event('blur'))
  view.dispose()
  vi.runAllTimers()
  view.send('keydown', { key: 'Escape' })
  expect(menu.open).toBe(true)
})
