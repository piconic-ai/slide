import { expect, test, vi } from 'vitest'
import { tabKey } from './tabs-client'

/** Three tabs, and what happens to them where a key is pressed on one. */
function press(key: string, at: number, held = {}) {
  const tabs = [0, 1, 2].map(() => ({ focus: vi.fn(), click: vi.fn() }))
  const row = { querySelectorAll: () => tabs }
  const currentTarget = Object.assign(tabs[at]!, { closest: () => row })
  const preventDefault = vi.fn()
  tabKey({
    key,
    currentTarget,
    preventDefault,
    ...held,
  } as unknown as KeyboardEvent)
  const chosen = tabs.findIndex(({ click }) => click.mock.calls.length > 0)
  // The one that is chosen has the focus, and no other key is taken.
  expect(tabs.findIndex(({ focus }) => focus.mock.calls.length > 0)).toBe(
    chosen,
  )
  expect(preventDefault).toHaveBeenCalledTimes(chosen < 0 ? 0 : 1)
  return chosen
}

test('F48-AC153: Given a row of tabs, When an arrow, Home or End is pressed, Then the next, the last or the first is chosen, around the ends, and other keys do nothing', () => {
  expect(press('ArrowRight', 0)).toBe(1)
  expect(press('ArrowRight', 2)).toBe(0)
  expect(press('ArrowLeft', 0)).toBe(2)
  expect(press('Home', 2)).toBe(0)
  expect(press('End', 0)).toBe(2)
  for (const key of ['Enter', 'ArrowDown', 'Tab', 'm'])
    expect(press(key, 1)).toBe(-1)
  // The way back of a browser.
  for (const held of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
    expect(press('ArrowLeft', 1, { [held]: true })).toBe(-1)
})
