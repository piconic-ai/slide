import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { closeMenuOf, mountDropdownMenu } from './dropdown-menu-client'

/** An element as far as the menu asks for one. */
class Part extends EventTarget {
  style: Record<string, string> = {}
  focus = vi.fn(() => {
    focused(this)
  })
  constructor(readonly name: string) {
    super()
  }
}
let held: unknown
const focused = (part: Part) => {
  held = part
}
const body = new Part('body')
const button = Object.assign(new Part('button'), {
  getBoundingClientRect: () => ({ top: 100, bottom: 144, right: 380 }),
})
const items = [new Part('copy'), new Part('delete')]
const menu = Object.assign(new Part('menu'), {
  id: 'menu 1',
  querySelectorAll: () => items,
  contains: (part: unknown) => items.includes(part as Part),
  hidePopover: vi.fn(),
})
const window = new EventTarget()

beforeEach(() => {
  held = body
  vi.stubGlobal('window', window)
  vi.stubGlobal('CSS', { escape: (text: string) => text })
  vi.stubGlobal('document', {
    body,
    get activeElement() {
      return held
    },
    documentElement: { clientWidth: 390, clientHeight: 600 },
    querySelector: (selector: string) =>
      selector === '[popovertarget="menu 1"]' ? button : null,
  })
})
afterEach(() => vi.unstubAllGlobals())

const toggle = (type: string, newState: string) =>
  menu.dispatchEvent(Object.assign(new Event(type), { newState }))
const press = (key: string) => {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key,
  })
  menu.dispatchEvent(event)
  return event.defaultPrevented
}

test('F54-AC14: Given a menu, When it is opened, moved through and left, Then it stands by its button, the arrows go round its items, and the button has the focus again', () => {
  mountDropdownMenu(menu as unknown as HTMLElement)
  toggle('beforetoggle', 'open')
  expect(menu.style).toEqual({ top: '148px', right: '10px', bottom: 'auto' })
  toggle('toggle', 'open')
  expect(held).toBe(items[0])
  expect(press('ArrowUp')).toBe(true)
  expect(held).toBe(items[1])
  expect(press('ArrowDown')).toBe(true)
  expect(held).toBe(items[0])
  expect(press('x')).toBe(false)
  // It follows its button while the page moves under it.
  button.getBoundingClientRect = () => ({ top: 500, bottom: 544, right: 380 })
  window.dispatchEvent(new Event('scroll'))
  expect(menu.style).toEqual({ top: 'auto', right: '10px', bottom: '104px' })
  expect(press('Tab')).toBe(false)
  expect(menu.hidePopover).toHaveBeenCalledOnce()
  toggle('beforetoggle', 'closed')
  toggle('toggle', 'closed')
  expect(held).toBe(button)
  button.getBoundingClientRect = () => ({ top: 0, bottom: 44, right: 380 })
  window.dispatchEvent(new Event('scroll'))
  expect(menu.style.bottom).toBe('104px')
})

test('F54-AC14: Given a menu that a press on something else closed, When that has the focus, Then the button does not take it back', () => {
  mountDropdownMenu(menu as unknown as HTMLElement)
  const field = new Part('field')
  held = field
  toggle('toggle', 'closed')
  expect(held).toBe(field)
})

test('F54-AC14: Given an item that is chosen, When its menu closes, Then the button has the focus before the choice is carried out', () => {
  menu.hidePopover.mockClear()
  held = items[1]
  closeMenuOf({ closest: () => menu } as unknown as Element)
  expect(menu.hidePopover).toHaveBeenCalledOnce()
  expect(held).toBe(button)
  held = body
  closeMenuOf({ closest: () => null } as unknown as Element)
  expect(held).toBe(body)
})
