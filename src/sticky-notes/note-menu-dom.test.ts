import { afterEach, expect, test, vi } from 'vitest'
import { createNoteMenuDom, setNoteMenuLift } from './note-menu-dom'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function fixture() {
  const button = { getBoundingClientRect: () => ({ bottom: 220 }) }
  const menu = {
    getBoundingClientRect: () => ({ height: 160 }),
    getClientRects: vi.fn(() => [{}]),
  }
  const frame = { getBoundingClientRect: () => ({ top: 50, bottom: 400 }) }
  const card = {
    getBoundingClientRect: () => ({ top: 180 }),
    closest: (selector: string) => (selector === '.end-card' ? frame : null),
  }
  const anchor = {
    querySelector: (selector: string) =>
      selector === 'button' ? button : selector === '.note-menu' ? menu : null,
    querySelectorAll: vi.fn(() => [button, menu]),
    closest: (selector: string) => (selector === '.note-card' ? card : null),
    contains: (target: unknown) => target === button,
    style: { setProperty: vi.fn() },
  }
  const element = anchor as unknown as HTMLElement
  return {
    dom: createNoteMenuDom(() => element),
    anchor,
    element,
    button,
    menu,
    frame,
  }
}

test('Given a mounted menu, when queried, then focus targets, containment and visibility follow the anchor', () => {
  const { dom, anchor, button, menu } = fixture()
  expect(dom.trigger()).toBe(button)
  expect(dom.items()).toEqual([button, menu])
  expect(anchor.querySelectorAll).toHaveBeenCalledWith(
    '[role="menu"] input:enabled, [role="menuitem"]',
  )
  expect(dom.contains(dom.trigger()!)).toBe(true)
  expect(dom.contains(null)).toBe(false)
  expect(dom.menuVisible()).toBe(true)
  menu.getClientRects.mockReturnValue([])
  expect(dom.menuVisible()).toBe(false)
  const missing = createNoteMenuDom(() => undefined)
  expect(missing.items()).toEqual([])
  expect(missing.bounds()).toBeUndefined()
  expect(missing.menuVisible()).toBe(false)
})

test('Given a visual viewport and end card, when measured, then each edge uses the tighter constraint', () => {
  const { dom, frame, element, anchor } = fixture()
  vi.stubGlobal('window', { visualViewport: { offsetTop: 20, height: 500 } })
  expect(dom.bounds()).toEqual({
    buttonBottom: 220,
    menuHeight: 160,
    viewportHeight: 400,
    cardTop: 130,
    gap: 8,
  })
  frame.getBoundingClientRect = () => ({ top: 0, bottom: 600 })
  expect(dom.bounds()).toMatchObject({ viewportHeight: 520, cardTop: 160 })
  anchor.closest = () => ({
    getBoundingClientRect: () => ({ top: 180 }),
    closest: () => null,
  })
  vi.stubGlobal('window', {})
  vi.stubGlobal('innerHeight', 700)
  expect(dom.bounds()).toMatchObject({ viewportHeight: 700, cardTop: 180 })
  setNoteMenuLift(element, 32)
  expect(anchor.style.setProperty).toHaveBeenCalledWith('--note-lift', '32px')
  setNoteMenuLift(element, 0)
  expect(anchor.style.setProperty).toHaveBeenLastCalledWith(
    '--note-lift',
    '0px',
  )
})

test('Given active menu listeners, when disconnected, then all capture and resize registrations are removed', () => {
  const events = () => ({
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  const doc = events()
  const viewport = events()
  const win = { ...events(), visualViewport: viewport }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', win)
  const observe = vi.fn()
  const disconnect = vi.fn()
  const observer = vi.fn(
    class {
      observe = observe
      disconnect = disconnect
    },
  )
  vi.stubGlobal('ResizeObserver', observer)
  const { dom, menu } = fixture()
  const hold = vi.fn(),
    outside = vi.fn(),
    update = vi.fn()
  const unlisten = dom.listen(hold, outside)
  const stop = dom.watchResize(update)
  expect(observer).toHaveBeenCalledWith(update)
  expect(observe).toHaveBeenCalledWith(menu)
  const presses = [
    ['pointerdown', hold, true],
    ['click', outside, true],
  ]
  expect(doc.addEventListener.mock.calls).toEqual(presses)
  for (const target of [win, viewport])
    expect(target.addEventListener.mock.calls).toEqual([['resize', update]])
  unlisten()
  stop()
  expect(doc.removeEventListener.mock.calls).toEqual(presses)
  expect(disconnect).toHaveBeenCalledOnce()
  for (const target of [win, viewport])
    expect(target.removeEventListener.mock.calls).toEqual([['resize', update]])
})

test('Given clipboard and deferred work, when scheduled, then text is written and cancelled timers stay silent', async () => {
  const dom = createNoteMenuDom(() => undefined)
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  await dom.writeClipboard('draft')
  expect(writeText).toHaveBeenCalledWith('draft')
  const callback = vi.fn()
  dom.defer(callback)
  expect(callback).not.toHaveBeenCalled()
  await Promise.resolve()
  expect(callback).toHaveBeenCalledOnce()
  vi.useFakeTimers()
  dom.cancel(dom.schedule(callback, 25))
  dom.schedule(callback, 50)
  vi.advanceTimersByTime(49)
  expect(callback).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1)
  expect(callback).toHaveBeenCalledTimes(2)
})
