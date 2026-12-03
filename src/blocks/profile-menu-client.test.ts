import { afterEach, expect, test, vi } from 'vitest'
import { observeProfileMenu } from './profile-menu-client'
afterEach(() => vi.unstubAllGlobals())

function openable(initial = false) {
  class Target extends EventTarget {}
  vi.stubGlobal('Node', Target)
  const other = { open: true }
  const document = Object.assign(new Target(), {
    querySelectorAll: () => [other],
  })
  const focus = vi.fn()
  const summary = { focus } as unknown as HTMLElement
  const menu = Object.assign(new Target(), {
    open: initial,
    ownerDocument: document,
    contains: vi.fn(() => false),
  })
  const seen = vi.fn()
  const dispose = observeProfileMenu(
    menu as unknown as HTMLDetailsElement,
    summary,
    seen,
  )
  const key = (value: string) =>
    document.dispatchEvent(Object.assign(new Event('keydown'), { key: value }))
  return { menu, other, document, focus, seen, dispose, key }
}

test('Given the native menu opened before hydration, when it mounts, then it reports expanded and closes an open header disclosure', () => {
  const v = openable(true)
  expect(v.seen).toHaveBeenCalledExactlyOnceWith(true)
  expect(v.other.open).toBe(false)
  v.menu.open = false
  v.menu.dispatchEvent(new Event('toggle'))
  expect(v.seen).toHaveBeenLastCalledWith(false)
})

test('Given an open profile menu, when the reader presses inside, outside, or Escape, then only an outside press or Escape closes it and Escape restores focus', () => {
  const v = openable()
  expect(v.other.open).toBe(true)
  v.menu.open = true
  v.menu.contains.mockReturnValue(true)
  v.document.dispatchEvent(new Event('click'))
  v.key('ArrowDown')
  expect(v.menu.open).toBe(true)
  v.menu.contains.mockReturnValue(false)
  v.document.dispatchEvent(new Event('click'))
  expect(v.menu.open).toBe(false)
  expect(v.focus).not.toHaveBeenCalled()
  v.menu.open = true
  v.key('Escape')
  expect(v.menu.open).toBe(false)
  expect(v.focus).toHaveBeenCalledTimes(1)
})

test('Given the reader departed, when the new page receives a click or Escape, then the old menu no longer handles it', () => {
  const v = openable(true)
  v.dispose()
  v.key('Escape')
  v.document.dispatchEvent(new Event('click'))
  expect(v.focus).not.toHaveBeenCalled()
  expect(v.menu.open).toBe(true)
})
