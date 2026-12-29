import { afterEach, expect, test, vi } from 'vitest'
import { mountDisclosureMenus } from './disclosure-menus-client'

class Element extends EventTarget {}
class Details extends Element {
  open = false
  summary = { focus: vi.fn(), setAttribute: vi.fn() }
  children: Details[] = []
  matches = (selector: string): boolean => selector === '[data-menu]'
  contains = (target: Node) =>
    Object.is(target, this) ||
    this.children.some((child) => Object.is(target, child))
  querySelectorAll = (selector: string) =>
    selector === 'details[open]'
      ? this.children.filter((child) => child.open)
      : []
  /** The list of the menu, which was scrolled the last time. */
  items = { scrollTop: 45 }
  querySelector = (selector: string) =>
    selector === 'summary' ? this.summary : this.items
  closest = (): Details | null => null
  scrollIntoView = vi.fn()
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

test('F03-AC279: Given an open account menu, When the language row opens, Then the menu stays open with all of the row in sight, and closing it collapses the row', () => {
  const menu = new Details()
  const row = new Details()
  row.matches = () => false
  row.closest = () => menu
  menu.children.push(row)
  // Unfolded in a menu that was closed again before the page was awake.
  row.open = true
  const before = scene(menu)
  expect(row.open).toBe(false)
  before.dispose()
  // Unfolded in one that is still open: all of it comes into sight.
  menu.open = true
  row.open = true
  scene(menu).dispose()
  expect(row.open).toBe(true)
  expect(row.scrollIntoView.mock.calls.splice(0)).toEqual([
    [{ block: 'nearest' }],
  ])
  row.open = false
  const view = scene(menu)
  view.send('click', { target: row })
  row.open = true
  view.send('toggle', { target: row })
  expect(menu.open).toBe(true)
  expect(row.open).toBe(true)
  expect(row.scrollIntoView).toHaveBeenCalledExactlyOnceWith({
    block: 'nearest',
  })
  // The word that the menu opened may come after that.
  view.send('toggle', { target: menu, oldState: 'closed' })
  expect(row.open).toBe(true)
  // It begins at its first line.
  expect(menu.items.scrollTop).toBe(0)
  // And the word that it closed after it is open again.
  view.send('toggle', { target: menu, oldState: 'open' })
  expect(menu.open).toBe(true)
  expect(row.open).toBe(false)
  row.open = true
  menu.open = false
  view.send('toggle', { target: menu })
  expect(row.open).toBe(false)
  view.send('toggle', { target: row })
  expect(row.scrollIntoView).toHaveBeenCalledOnce()
  view.dispose()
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
