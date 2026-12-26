import { expect, test, vi } from 'vitest'
import { createNoteMenuController } from './note-menu-controller'

function item() {
  return {
    focus: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }
}
function event(key = '', target = item()) {
  return {
    key,
    target,
    defaultPrevented: false,
    isTrusted: true,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  }
}
function fixture(lift = true) {
  let open = false
  const trigger = item()
  const choices = [item(), item()]
  const disconnect = vi.fn()
  const stopResize = vi.fn()
  const timers = new Set<() => void>()
  const deps = {
    open: () => open,
    setOpen: (value: boolean) => {
      open = value
    },
    trigger: vi.fn<() => ReturnType<typeof item> | null>(() => trigger),
    items: () => choices,
    contains: (target: EventTarget | null) =>
      choices.some((choice) => choice === target),
    listen: vi.fn(() => disconnect),
    defer: vi.fn<(callback: () => void) => void>(),
    watchResize: vi.fn((_callback: () => void) => stopResize),
    onMenuLift: lift ? vi.fn() : undefined,
    menuVisible: vi.fn(() => true),
    bounds: vi.fn<
      () =>
        | {
            buttonBottom: number
            menuHeight: number
            viewportHeight: number
            cardTop: number
            gap: number
          }
        | undefined
    >(() => ({
      buttonBottom: 90,
      menuHeight: 40,
      viewportHeight: 100,
      cardTop: 50,
      gap: 8,
    })),
    reveal: vi.fn(),
    settle: vi.fn(),
    onDelete: vi.fn(),
    onColor: vi.fn(),
    onColorPress: vi.fn(),
    copyText: () => 'my note',
    writeClipboard: vi
      .fn<(text: string) => Promise<void>>()
      .mockResolvedValue(undefined),
    labels: () => ({ copied: 'ok', copyFailed: 'failed' }),
    setFeedback: vi.fn(),
    schedule: vi.fn((callback: () => void, _delay: number) => {
      timers.add(callback)
      return callback
    }),
    cancel: (timer?: () => void) => {
      if (timer) timers.delete(timer)
    },
  }
  const menu = createNoteMenuController(deps)
  function show() {
    menu.toggle()
    deps.defer.mock.lastCall![0]()
  }
  return { menu, deps, choices, trigger, timers, disconnect, stopResize, show }
}

test('Given an open menu, when resizing and then hiding it, then lift is remeasured and listeners are released without moving focus', () => {
  const { menu, deps, choices, trigger, show, disconnect, stopResize } =
    fixture()
  show()
  expect(choices[0].focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(deps.onMenuLift?.mock.calls).toEqual([[0], [38]])
  const [resize] = deps.watchResize.mock.calls[0]
  deps.bounds.mockReturnValueOnce(undefined)
  resize()
  deps.bounds.mockReturnValueOnce({
    buttonBottom: 30,
    menuHeight: 10,
    viewportHeight: 100,
    cardTop: 20,
    gap: 8,
  })
  resize()
  expect(deps.onMenuLift?.mock.calls.slice(2)).toEqual([[0], [0], [0]])
  deps.menuVisible.mockReturnValue(false)
  resize()
  expect(deps.open()).toBe(false)
  expect(disconnect).toHaveBeenCalledOnce()
  expect(stopResize).toHaveBeenCalledOnce()
  expect(trigger.focus).not.toHaveBeenCalled()
  menu.updateLift()
  expect(deps.onMenuLift).toHaveBeenCalledTimes(6)
})

test('Given a menu hidden on opening or closed before rendering, when deferred work runs, then it never starts observing', () => {
  const { menu, deps, choices, show } = fixture()
  deps.menuVisible.mockReturnValue(false)
  show()
  menu.toggle()
  menu.toggle()
  deps.defer.mock.lastCall![0]()
  expect(deps.watchResize).not.toHaveBeenCalled()
  expect(choices[0].focus).not.toHaveBeenCalled()
})

test('Given menu choices, when navigating, then arrows wrap and Escape consumes the event and restores trigger focus', () => {
  const { menu, deps, trigger, choices, show } = fixture(false)
  const left = event('ArrowLeft', choices[0])
  menu.key(left)
  expect(left.preventDefault).not.toHaveBeenCalled()
  show()
  menu.updateLift()
  expect(deps.watchResize).not.toHaveBeenCalled()
  menu.key(left)
  expect(choices[1].focus).toHaveBeenCalledOnce()
  expect(left.stopPropagation).toHaveBeenCalledOnce()
  expect(left.preventDefault).toHaveBeenCalledOnce()
  menu.key(event('ArrowRight', choices[1]))
  expect(choices[0].focus).toHaveBeenLastCalledWith()
  for (const ignored of [
    event('Tab'),
    { ...event('ArrowRight'), defaultPrevented: true },
  ]) {
    menu.key(ignored)
    expect(ignored.preventDefault).not.toHaveBeenCalled()
    expect(ignored.stopPropagation).not.toHaveBeenCalled()
  }
  const escape = { ...event('Escape'), defaultPrevented: true }
  menu.key(escape)
  expect(escape.preventDefault).toHaveBeenCalledOnce()
  expect(escape.stopPropagation).toHaveBeenCalledOnce()
  expect(trigger.focus).toHaveBeenCalledOnce()
  expect(deps.open()).toBe(false)
})

test('Given an open menu, when pressing or clicking outside, then only trusted outside events are consumed and only the click closes', () => {
  const { menu, deps, choices, trigger, show } = fixture()
  show()
  for (const ignored of [
    event('', choices[0]),
    { ...event(), isTrusted: false },
  ]) {
    menu.holdFocus(ignored)
    menu.outside(ignored)
    expect(ignored.preventDefault).not.toHaveBeenCalled()
    expect(ignored.stopPropagation).not.toHaveBeenCalled()
    expect(deps.open()).toBe(true)
  }
  const press = event()
  menu.holdFocus(press)
  expect(press.preventDefault).toHaveBeenCalledOnce()
  expect(press.stopPropagation).toHaveBeenCalledOnce()
  expect(deps.open()).toBe(true)
  const click = event()
  menu.outside(click)
  expect(click.preventDefault).toHaveBeenCalledOnce()
  expect(click.stopPropagation).toHaveBeenCalledOnce()
  expect(trigger.focus).toHaveBeenCalledOnce()
  expect(deps.open()).toBe(false)
})

test.each(['focusOut', 'cleanup', 'toggle', 'choose', 'pressColor'] as const)(
  'Given a lifted menu, when closing with %s, then listeners and lift are released',
  (path) => {
    const { menu, deps, trigger, choices, disconnect, stopResize, show } =
      fixture()
    const press = event()
    menu.choose(press, 'green')
    menu.pressColor(press)
    menu.focusOut({ relatedTarget: trigger })
    show()
    menu.focusOut({ relatedTarget: null })
    menu.focusOut({ relatedTarget: choices[0] })
    menu.pressColor(press)
    expect(deps.open()).toBe(true)
    if (path === 'focusOut') menu.focusOut({ relatedTarget: item() })
    else if (path === 'choose') {
      menu.choose(press, 'red')
      expect(deps.onColor).toHaveBeenLastCalledWith(press, 'red')
    } else if (path === 'pressColor') {
      deps.onColorPress.mockImplementationOnce(() => {
        press.defaultPrevented = true
      })
      menu.pressColor(press)
    } else menu[path]()
    expect(deps.open()).toBe(false)
    expect(disconnect).toHaveBeenCalledOnce()
    expect(stopResize).toHaveBeenCalledOnce()
    expect(deps.onMenuLift).toHaveBeenLastCalledWith(0)
    expect(trigger.focus).toHaveBeenCalledTimes(
      Number(path !== 'focusOut' && path !== 'cleanup'),
    )
  },
)

test('Given overlapping copies, when each settles, then the latest feedback gets its own two seconds and cleanup cancels expiry', async () => {
  const { menu, deps, show, timers } = fixture()
  const first = Promise.withResolvers<void>()
  deps.writeClipboard.mockReturnValueOnce(first.promise)
  show()
  const pending = menu.copy()
  expect(deps.open()).toBe(false)
  await menu.copy()
  expect(deps.writeClipboard).toHaveBeenCalledWith('my note')
  expect(deps.setFeedback).toHaveBeenLastCalledWith('ok')
  const [earlier] = timers
  first.reject(new Error('denied'))
  await pending
  expect(deps.setFeedback).toHaveBeenLastCalledWith('failed')
  expect(timers.has(earlier)).toBe(false)
  expect(timers.size).toBe(1)
  expect(deps.schedule.mock.calls.map(([, delay]) => delay)).toEqual([
    2000, 2000,
  ])
  for (const expire of timers) expire()
  expect(deps.setFeedback).toHaveBeenLastCalledWith('')
  await menu.copy()
  menu.cleanup()
  expect(timers.size).toBe(0)
})

test('Given no enabled items or trigger, when opening and closing, then focus is optional', () => {
  const { menu, deps, choices, show } = fixture(false)
  choices.length = 0
  deps.trigger.mockReturnValue(null)
  show()
  menu.toggle()
  expect(deps.open()).toBe(false)
})

test('F48-AC76: Given colours that cannot be chosen yet, when the menu opens, then its button has the focus, so that Escape closes the menu alone', () => {
  const { menu, deps, choices, trigger, show } = fixture()
  choices.length = 0
  show()
  expect(trigger.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  const escape = event('Escape', trigger)
  menu.key(escape)
  expect(deps.open()).toBe(false)
  expect(escape.stopPropagation).toHaveBeenCalledOnce()
})

test('Given an open menu, when deleting, then it closes without focusing its trigger', () => {
  const { menu, deps, trigger, show } = fixture()
  show()
  menu.remove()
  expect(deps.open()).toBe(false)
  expect(deps.onDelete).toHaveBeenCalledOnce()
  expect(trigger.focus).not.toHaveBeenCalled()
})
