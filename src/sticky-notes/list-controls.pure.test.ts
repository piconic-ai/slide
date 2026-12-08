import { expect, test, vi } from 'vitest'
import { bindListControls, createListControls } from './list-controls'

function menu(count = 3) {
  let open = false
  let focused = '1'
  const items = Array.from({ length: count }, (_, index) => ({
    focus: () => {
      focused = String(index)
    },
  }))
  const showSearch = vi.fn()
  const controls = createListControls<string | null>({
    menuOpen: () => open,
    setMenuOpen: (value) => {
      open = value
    },
    showSearch,
    focusSearch: () => {
      focused = 'search'
    },
    focusChecked: () => {
      focused = '1'
    },
    focusSort: () => {
      focused = 'sort'
    },
    insideSort: (target) => target === 'sort',
    insideMenu: (target) => target === 'item',
    items: () => items,
    active: () => items[Number(focused)],
  })
  return { controls, showSearch, open: () => open, focused: () => focused }
}

test('Given a sort menu, its trigger opens the checked choice and search closes the menu', () => {
  const { controls, open, focused, showSearch } = menu()
  for (const key of ['Tab', 'ArrowDown', 'Enter', ' ']) {
    const preventDefault = vi.fn()
    controls.sortKey({ key, preventDefault })
    expect(open()).toBe(key !== 'Tab')
    expect(preventDefault).toHaveBeenCalledTimes(Number(key !== 'Tab'))
    if (open()) controls.toggleMenu()
  }
  controls.toggleMenu()
  expect(open()).toBe(true)
  expect(focused()).toBe('1')
  controls.openSearch()
  expect(showSearch).toHaveBeenCalledOnce()
  expect(open()).toBe(false)
  expect(focused()).toBe('search')
})

test.each(['outside', null])(
  'Given focus or a click at %s, only leaving both controls closes the menu',
  (outside) => {
    const { controls, open } = menu()
    controls.toggleMenu()
    for (const inside of ['sort', 'item']) {
      controls.closeOutside(inside)
      expect(open()).toBe(true)
    }
    controls.closeOutside(outside)
    expect(open()).toBe(false)
  },
)

test('Given menu focus, navigation wraps, Space activates links, Tab delegates, and Escape restores the trigger', () => {
  const { controls, focused, open } = menu()
  controls.toggleMenu()
  const click = vi.fn()
  function press(key: string, link: { click(): void } | null = null) {
    const preventDefault = vi.fn()
    controls.menuKey({ key, preventDefault }, link)
    return preventDefault
  }
  for (const [key, index] of [
    ['End', '2'],
    ['ArrowDown', '0'],
    ['ArrowUp', '2'],
    ['Home', '0'],
  ]) {
    expect(press(key)).toHaveBeenCalledOnce()
    expect(focused()).toBe(index)
  }
  expect(press(' ', { click })).toHaveBeenCalledOnce()
  expect(click).toHaveBeenCalledOnce()
  expect(press(' ')).not.toHaveBeenCalled()
  expect(press('Tab')).not.toHaveBeenCalled()
  expect(open()).toBe(true)
  expect(press('Escape')).toHaveBeenCalledOnce()
  expect(open()).toBe(false)
  expect(focused()).toBe('sort')
  menu(0).controls.menuKey({ key: 'Home', preventDefault: vi.fn() }, null)
})

test('Menu refs support deferred focus, keyboard activation and outside listeners', () => {
  class FakeNode extends EventTarget {}
  class Link extends FakeNode {
    focus = vi.fn()
    click = vi.fn()
  }
  const link = new Link()
  const sort = {
    focus: vi.fn(),
    contains: (target: unknown) => target === sortNode,
  }
  const sortNode = new FakeNode()
  const input = { focus: vi.fn() }
  const menu = {
    contains: (target: unknown) => target === link,
    querySelector: vi.fn().mockReturnValue(null),
    querySelectorAll: () => [link],
  }
  const doc = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    activeElement: link,
  }
  let open = false
  const setSearching = vi.fn()
  const controls = bindListControls(
    {
      menuOpen: () => open,
      setMenuOpen: (next) => {
        open = next
      },
      setSearching,
    },
    {
      document: doc,
      Node: FakeNode,
      HTMLAnchorElement: Link,
      queueMicrotask: (task: () => void) => task(),
    } as unknown as Parameters<typeof bindListControls>[1],
  )
  const key = (key: string, target: unknown) =>
    controls.menuKey({
      key,
      target,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent)
  expect(doc.addEventListener).not.toHaveBeenCalled()
  controls.openSearch()
  controls.toggleMenu()
  key('Home', null)
  key('Escape', null)
  controls.closeOutside(link)
  controls.inputRef(input as unknown as HTMLInputElement)
  controls.sortRef(sort as unknown as HTMLButtonElement)
  controls.menuRef(menu as unknown as HTMLElement)
  controls.toggleMenu()
  controls.openSearch()
  expect(input.focus).toHaveBeenCalledOnce()
  expect(setSearching).toHaveBeenCalledWith(true)
  menu.querySelector.mockReturnValue(link)
  controls.toggleMenu()
  expect(link.focus).toHaveBeenCalledOnce()
  key('Home', link)
  expect(link.focus).toHaveBeenCalledTimes(2)
  key(' ', link)
  expect(link.click).toHaveBeenCalledOnce()
  const stopListening = controls.listenOutside()
  const [[, click], [, focusOut]] = doc.addEventListener.mock.calls
  click({ target: sortNode })
  focusOut({ relatedTarget: link })
  expect(open).toBe(true)
  click({ target: {} })
  expect(open).toBe(false)
  controls.toggleMenu()
  focusOut({ relatedTarget: null })
  expect(open).toBe(false)
  key('Escape', null)
  expect(sort.focus).toHaveBeenCalledOnce()
  stopListening()
  expect(doc.removeEventListener.mock.calls).toEqual([
    ['click', click],
    ['focusout', focusOut],
  ])
})
