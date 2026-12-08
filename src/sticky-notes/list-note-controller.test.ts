import { afterEach, expect, test, vi } from 'vitest'
import { writeCardMemo } from './end-card-client'
import { createListNoteController } from './list-note-controller'
import type { StickyColor } from './note-rules'
import { stickyText } from './viewer-text'

const t = stickyText.en
const saved = () => Response.json({ note: { id: 'note/1' } })
function editor() {
  vi.useFakeTimers()
  let open = false
  let memo = 'original'
  let color: StickyColor = 'green'
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => saved())
  const view = {
    assign: vi.fn(),
    focusMemo: vi.fn(),
    focusTrigger: vi.fn(),
    setError: vi.fn(),
    setStatus: vi.fn(),
    setGone: vi.fn(),
  }
  const controller = createListNoteController(
    { id: 'note/1', note: memo, color },
    'en',
    {
      ...view,
      schedule: (callback, delay) => setTimeout(callback, delay),
      cancel: (timer) => clearTimeout(timer),
      patch: (action, options) =>
        writeCardMemo('', action, fetchImpl, undefined, options),
      path: () => '/my/sticky-notes?q=a+b',
      open: () => open,
      setOpen: (value) => {
        open = value
      },
      memo: () => memo,
      setMemo: (value) => {
        memo = value
      },
      color: () => color,
      setColor: (value) => {
        color = value
      },
    },
  )
  return { controller, view, fetchImpl, open: () => open }
}
afterEach(() => {
  vi.useRealTimers()
})

test('Typing replaces the debounce, including a change to an empty memo', async () => {
  const { controller, view, fetchImpl } = editor()
  controller.show()
  expect(view.focusMemo).toHaveBeenCalledOnce()
  controller.input('first')
  await vi.advanceTimersByTimeAsync(699)
  controller.input('')
  await vi.advanceTimersByTimeAsync(699)
  expect(fetchImpl).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
    '/api/sticky-notes/note%2F1',
    expect.objectContaining({
      method: 'PATCH',
      keepalive: true,
      body: '{"note":""}',
    }),
  )
  expect(view.setStatus).toHaveBeenLastCalledWith(t.savedShort)
  expect(view.setError).toHaveBeenLastCalledWith('')
})

test('While a save is pending, rapid edits, a color change and close send just the latest draft after its reply', async () => {
  const { controller, view, fetchImpl, open } = editor()
  let reply!: (value: Response) => void
  fetchImpl.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        reply = resolve
      }),
  )
  controller.show()
  controller.input('first')
  const blur = controller.flush()
  controller.input('second')
  controller.input('latest')
  controller.choose('red')
  controller.close()
  expect(open()).toBe(false)
  expect(view.focusTrigger).toHaveBeenCalledOnce()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  controller.show()
  reply(saved())
  await blur
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  expect(fetchImpl.mock.calls[1][1]?.body).toBe(
    '{"note":"latest","color":"red"}',
  )
  expect(view.setStatus).toHaveBeenLastCalledWith('')
})

test('A color change immediately saves, and only an open non-composing Escape closes', async () => {
  const { controller, view, open, fetchImpl } = editor()
  const escape = { key: 'Escape', isComposing: false }
  controller.key(escape)
  expect(view.focusTrigger).not.toHaveBeenCalled()
  controller.show()
  controller.key({ ...escape, key: 'Tab' })
  controller.key({ ...escape, isComposing: true })
  expect(open()).toBe(true)
  controller.choose('red')
  expect(fetchImpl.mock.calls[0][1]?.body).toBe('{"color":"red"}')
  controller.key(escape)
  expect(open()).toBe(false)
  await vi.runAllTimersAsync()
})

test.each(['pagehide', 'visibilitychange'])(
  '%s flushes a pending edit before debounce',
  async (event) => {
    const { controller, fetchImpl } = editor()
    const page = new EventTarget()
    const doc = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    })
    const disconnect = controller.listen(page, doc)
    controller.input('pending')
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(fetchImpl).not.toHaveBeenCalled()
    doc.visibilityState = 'hidden'
    const target = event === 'pagehide' ? page : doc
    target.dispatchEvent(new Event(event))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(700)
    disconnect()
    controller.input('next')
    target.dispatchEvent(new Event(event))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  },
)

test('An overlong memo stays local and can be shortened to the Unicode limit', async () => {
  const { controller, view, fetchImpl } = editor()
  controller.input('😀'.repeat(1001))
  await controller.flush()
  expect(view.setError).toHaveBeenLastCalledWith(t.tooLong)
  expect(fetchImpl).not.toHaveBeenCalled()
  controller.input('😀'.repeat(1000))
  await controller.flush()
  expect(view.setStatus).toHaveBeenLastCalledWith(t.savedShort)
})

test.each([401, 403, 404, 500, 'offline'] as const)(
  'Save failure %s keeps the appropriate recovery',
  async (cause) => {
    const { controller, view, fetchImpl } = editor()
    if (cause === 'offline')
      fetchImpl.mockRejectedValueOnce(new TypeError('offline'))
    else fetchImpl.mockResolvedValueOnce(new Response(null, { status: cause }))
    controller.input('pending')
    await controller.flush()
    if (cause === 401) {
      expect(view.assign).toHaveBeenCalledWith(
        '/login?to=%2Fmy%2Fsticky-notes%3Fq%3Da%2Bb',
      )
    } else if (cause === 404) {
      expect(view.setGone).toHaveBeenCalledWith(true)
      expect(view.setError).toHaveBeenLastCalledWith(t.gone)
      controller.input('late input')
      await controller.flush()
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(view.setError).toHaveBeenLastCalledWith(t.gone)
    } else {
      expect(view.setError).toHaveBeenLastCalledWith(
        cause === 403 ? t.changeForbidden : t.changeError,
      )
      await controller.flush()
      expect(view.setStatus).toHaveBeenLastCalledWith(t.savedShort)
    }
  },
)
