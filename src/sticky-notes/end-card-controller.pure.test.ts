import { expect, test, vi } from 'vitest'
import { createEndCardController } from './end-card-controller'

function fixture(
  options: { signedOut?: boolean; returning?: boolean; page?: 1 | 2 } = {},
) {
  const url = 'https://example.org/talk'
  const page = {
    currentSlide: options.page === 1 ? '/talk' : '/talk/2',
    slideTotal: String(options.page ?? 2),
  }
  let now = 0
  const timers = new Map<() => void, number>()
  async function advance(ms: number) {
    now += ms
    for (const [callback, deadline] of timers) {
      if (deadline <= now) {
        timers.delete(callback)
        callback()
      }
    }
    // Let showUncovered resume after what it waits for has settled already.
    await Promise.resolve()
  }
  let open = false
  const disconnect = vi.fn()
  const restoreFocus = vi.fn()
  const deps = {
    memo: { open: vi.fn(), close: vi.fn(async () => {}), dispose: vi.fn() },
    url,
    isSignedIn: !options.signedOut,
    href: () =>
      url + '/2?q=1' + (options.returning ? '&sticky=card' : '') + '#end',
    page: () => page,
    schedule(callback: () => void, delay: number) {
      timers.set(callback, now + delay)
      return callback
    },
    cancel(timer?: () => void) {
      if (timer) timers.delete(timer)
    },
    assign: vi.fn(),
    replace: vi.fn(),
    listen: vi.fn(() => disconnect),
    fullscreen: vi.fn(() => false),
    settled: vi.fn(() => Promise.resolve()),
    dialogOpen: vi.fn(() => false),
    isSheetOut: vi.fn(() => false),
    isOffered: vi.fn(() => false),
    promptLogin: vi.fn(),
    markOpen: vi.fn(),
    focusCard: vi.fn(),
    captureFocus: () => restoreFocus,
    open: () => open,
    setOpen: (value: boolean) => {
      open = value
    },
    setUrl: vi.fn(),
    setSlide: vi.fn(),
  }
  const card = createEndCardController(deps)
  card.mount()
  return { card, deps, page, advance, disconnect, restoreFocus }
}

test('F48-AC22/33: Given a brief last-page visit, when the reader leaves and returns, then only a full second opens the card, on the memo of that page', async () => {
  const { card, deps, page, advance, restoreFocus } = fixture()
  await advance(999)
  page.currentSlide = '/talk/1'
  card.refresh()
  await advance(1)
  expect(deps.open()).toBe(false)
  page.currentSlide = '/talk/2'
  card.refresh()
  await advance(999)
  expect(deps.open()).toBe(false)
  await advance(1)
  expect(deps.open()).toBe(true)
  expect(deps.markOpen).toHaveBeenLastCalledWith(true)
  expect(deps.memo.open).toHaveBeenCalledExactlyOnceWith(2)
  page.currentSlide = '/talk/1'
  card.refresh()
  expect(deps.open()).toBe(false)
  expect(restoreFocus).toHaveBeenCalledOnce()
  // What was written is kept without waiting for a pause.
  expect(deps.memo.close).toHaveBeenCalledOnce()
  expect(deps.setUrl).toHaveBeenLastCalledWith('https://example.org/talk/1')
  expect(deps.setSlide).toHaveBeenLastCalledWith('/talk/1')
})

test('F48-AC139: Given a sheet that waits for the card to go, When the card is closed, Then the focus is back where it was before the sheet can take it', async () => {
  const { card, deps, advance, restoreFocus } = fixture()
  await advance(1000)
  deps.markOpen.mockImplementation((isOpen: boolean) => {
    if (!isOpen) expect(restoreFocus).toHaveBeenCalledOnce()
  })
  card.close()
  expect(deps.markOpen).toHaveBeenLastCalledWith(false)
  expect(restoreFocus).toHaveBeenCalledOnce()
})

test('F48-AC38: Given Escape during composition or another dialog, when Escape later dismisses the card, then it stays closed on return', async () => {
  const { card, deps, page, advance } = fixture()
  await advance(1000)
  card.escape({ key: 'Escape', isComposing: true })
  expect(deps.open()).toBe(true)
  deps.dialogOpen.mockReturnValue(true)
  card.escape({ key: 'Escape', isComposing: false })
  expect(deps.open()).toBe(true)
  deps.dialogOpen.mockReturnValue(false)
  card.escape({ key: 'Escape', isComposing: false })
  expect(deps.open()).toBe(false)
  page.currentSlide = '/talk/1'
  card.refresh()
  page.currentSlide = '/talk/2'
  card.refresh()
  await advance(1000)
  expect(deps.open()).toBe(false)
})

test('F48-AC33, F48-AC127: Given a login return, when mounted and later toggling fullscreen, then the marker is consumed once and fullscreen suppresses the card', async () => {
  const { card, deps, advance } = fixture({ returning: true })
  expect(deps.replace.mock.lastCall![0].href).toBe(
    'https://example.org/talk/2?q=1#end',
  )
  expect(deps.open()).toBe(true)
  deps.fullscreen.mockReturnValue(true)
  card.refresh()
  expect(deps.open()).toBe(false)
  deps.fullscreen.mockReturnValue(false)
  card.refresh()
  expect(deps.open()).toBe(false)
  await advance(1000)
  expect(deps.open()).toBe(true)
})

test.each([
  [1, '/talk?sticky=card'],
  [2, '/talk/2?sticky=card'],
] as const)(
  'F48-AC127: Given the card on page %i and a session that ended, When one signs in, Then they are back on that page',
  async (page, to) => {
    const { card, deps, advance } = fixture({ page })
    await advance(1000)
    card.login()
    expect(deps.assign).toHaveBeenCalledExactlyOnceWith(
      '/login?to=' + encodeURIComponent(to),
    )
  },
)

test.each([false, true])(
  'F48-AC127: Given signedOut=%s, when requesting memo input, then only a visitor opens the login prompt, and only a reader has a memo',
  async (signedOut) => {
    const { card, deps, advance } = fixture({ signedOut })
    await advance(1000)
    const event = { preventDefault: vi.fn() }
    expect(card.requireLogin(event)).toBe(signedOut)
    expect(event.preventDefault).toHaveBeenCalledTimes(signedOut ? 1 : 0)
    expect(deps.promptLogin).toHaveBeenCalledTimes(signedOut ? 1 : 0)
    card.close()
    expect(deps.memo.open).toHaveBeenCalledTimes(signedOut ? 0 : 1)
    expect(deps.memo.close).toHaveBeenCalledTimes(signedOut ? 0 : 1)
  },
)

test('F48-AC33: Given a pending display, when cleaned up, then no timer fires and the viewer is unmarked and disconnected', async () => {
  const { card, deps, advance, disconnect } = fixture()
  card.cleanup()
  await advance(1000)
  expect(deps.open()).toBe(false)
  expect(deps.memo.dispose).toHaveBeenCalledOnce()
  expect(deps.markOpen).toHaveBeenLastCalledWith(false)
  expect(disconnect).toHaveBeenCalledOnce()
})

test('Given a dialog opened during the wait, when the second passes then the card waits, and once the dialog closes it opens a second later', async () => {
  const { card, deps, advance } = fixture()
  deps.dialogOpen.mockReturnValue(true)
  await advance(1000)
  expect(deps.open()).toBe(false)
  deps.dialogOpen.mockReturnValue(false)
  card.refresh()
  await advance(999)
  expect(deps.open()).toBe(false)
  await advance(1)
  expect(deps.open()).toBe(true)
})

test('F48-AC139: Given the last page in view for half a second, When the sheet comes out, and what was given up on it can be had back for a while, Then the card comes a second after that', async () => {
  const { card, deps, advance } = fixture()
  await advance(500)
  deps.isSheetOut.mockReturnValue(true)
  card.refresh()
  await advance(100)
  deps.isSheetOut.mockReturnValue(false)
  deps.isOffered.mockReturnValue(true)
  card.refresh()
  await advance(5000)
  expect(deps.open()).toBe(false)
  deps.isOffered.mockReturnValue(false)
  card.refresh()
  await advance(999)
  expect(deps.open()).toBe(false)
  await advance(1)
  expect(deps.open()).toBe(true)
})

test('F48-AC38, F48-AC110: Given the card, When Escape is pressed while a sheet is out beside it, Then that is for the sheet, and else for the card, also where something can be had back', async () => {
  const { card, deps, advance } = fixture()
  await advance(1000)
  const escape = () => card.escape({ key: 'Escape', isComposing: false })
  deps.isSheetOut.mockReturnValue(true)
  escape()
  expect(deps.open()).toBe(true)
  deps.isSheetOut.mockReturnValue(false)
  deps.isOffered.mockReturnValue(true)
  escape()
  expect(deps.open()).toBe(false)
})

test.each(['leave', 'return', 'cleanup', 'dialog'])(
  'F50-AC45: Given slides that wait for their translation, When that is interrupted by %s, Then the old wait cannot open the card',
  async (reason) => {
    const { card, deps, page, advance } = fixture()
    const settled = Promise.withResolvers<void>()
    deps.settled.mockReturnValueOnce(settled.promise)
    await advance(1000)
    expect(deps.open()).toBe(false)
    if (reason === 'cleanup') card.cleanup()
    else if (reason === 'dialog') deps.dialogOpen.mockReturnValue(true)
    else {
      page.currentSlide = '/talk/1'
      card.refresh()
      if (reason === 'return') {
        page.currentSlide = '/talk/2'
        card.refresh()
      }
    }
    settled.resolve()
    await advance(0)
    await advance(0)
    expect(deps.open()).toBe(false)
    if (reason !== 'return') return
    await advance(1000)
    expect(deps.open()).toBe(true)
  },
)

test('F50-AC45: Given slides that wait for their translation, When it is there, Then the card opens', async () => {
  const { deps, advance } = fixture()
  const settled = Promise.withResolvers<void>()
  deps.settled.mockReturnValueOnce(settled.promise)
  await advance(1000)
  settled.resolve()
  await advance(0)
  await advance(0)
  expect(deps.open()).toBe(true)
})
