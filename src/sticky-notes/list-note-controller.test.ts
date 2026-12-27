import { afterEach, expect, test, vi } from 'vitest'
import { writeCardMemo } from './end-card-client'
import { bindListNote } from './list-note-controller'
import type { StickyColor } from './note-rules'
import { stickyText } from './viewer-text'

const t = stickyText.en
const saved = () => Response.json({ note: { id: 'note/1' } })
function editor(attach = true, browser = true) {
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
  const field = { value: '', focus: view.focusMemo, setSelectionRange: vi.fn() }
  const trigger = { focus: view.focusTrigger }
  let inside = false
  const page = Object.assign(new EventTarget(), {
    setTimeout,
    clearTimeout,
    innerWidth: 1280,
  })
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const env = {
    window: browser ? page : undefined,
    document: doc,
    location: {
      pathname: '/my/sticky-notes',
      search: '?q=a+b',
      assign: view.assign,
    },
    fetch: fetchImpl,
    queueMicrotask: (callback: () => void) => callback(),
  }
  const controller = bindListNote(
    { id: 'note/1', note: memo, color, lang: 'en', page: null },
    {
      ...view,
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
    writeCardMemo,
    env as unknown as Parameters<typeof bindListNote>[3],
  )
  const entry = {
    hidden: false,
    dataset: { color: 'green' },
    closest: () => null,
    toggleAttribute: vi.fn(),
    querySelector: () => null,
    style: { removeProperty: vi.fn() },
  }
  const root = {
    contains: () => inside,
    closest: () => entry,
    querySelector: (selector: string) =>
      selector === 'textarea' ? field : trigger,
  }
  if (attach) controller.rootRef(root as unknown as HTMLElement)
  return {
    controller,
    page,
    doc,
    root,
    entry,
    field,
    view,
    fetchImpl,
    open: () => open,
    within: (value: boolean) => {
      inside = value
    },
  }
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

test('A press outside an open note ends editing at the click, not at the press, and saves once', async () => {
  const { controller, doc, view, open, within, fetchImpl } = editor()
  const disconnect = controller.connect()
  const fire = (...events: string[]) =>
    events.forEach((event) => doc.dispatchEvent(new Event(event)))
  const answered = () => vi.advanceTimersByTimeAsync(0)
  fire('pointerdown', 'pointerup', 'click')
  expect(view.focusTrigger).not.toHaveBeenCalled()
  controller.show()
  controller.input('typed')
  within(true)
  fire('pointerdown', 'pointerup', 'click')
  expect(open()).toBe(true)
  within(false)
  // The focus that follows a press, and the press itself, leave it open.
  fire('pointerdown', 'focusin')
  expect(open()).toBe(true)
  expect(fetchImpl).not.toHaveBeenCalled()
  fire('pointerup')
  expect(open()).toBe(true)
  fire('click')
  await answered()
  expect(open()).toBe(false)
  expect(view.focusTrigger).not.toHaveBeenCalled()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][1]?.body).toBe('{"note":"typed"}')
  await vi.runAllTimersAsync()
  fire('pointerdown', 'pointerup', 'click', 'focusin')
  await answered()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  // A press that is cancelled (a scroll) never ends editing.
  controller.show()
  fire('pointerdown', 'pointercancel')
  fire('pointerdown', 'pointercancel')
  expect(open()).toBe(true)
  // Unlike a stale press, a click without a press outside changes nothing.
  within(true)
  fire('pointerdown', 'pointerup')
  within(false)
  fire('click')
  expect(open()).toBe(true)
  disconnect?.()
  fire('pointerdown', 'pointerup', 'click')
  expect(open()).toBe(true)
})

test('Focus moving outside without a pointer (Tab) ends editing and saves, once per time it leaves', async () => {
  const { controller, doc, view, open, within, fetchImpl } = editor()
  controller.connect()
  const focus = () => doc.dispatchEvent(new Event('focusin'))
  controller.show()
  controller.input('typed')
  // Outside before the focus ever entered the note: nothing to end.
  focus()
  await vi.advanceTimersByTimeAsync(0)
  expect(open()).toBe(true)
  within(true)
  focus()
  within(false)
  focus()
  await vi.advanceTimersByTimeAsync(0)
  expect(open()).toBe(false)
  expect(view.focusTrigger).not.toHaveBeenCalled()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  await vi.runAllTimersAsync()
})

test('F48-AC100: Given a memo that cannot be saved, when pressing outside, then the note stays open until it can be saved; Escape still closes', async () => {
  const { controller, doc, view, open, fetchImpl } = editor()
  controller.connect()
  const click = async () => {
    ;['pointerdown', 'pointerup', 'click'].forEach((name) =>
      doc.dispatchEvent(new Event(name)),
    )
    await vi.advanceTimersByTimeAsync(0)
  }
  controller.show()
  controller.input('😀'.repeat(301))
  await click()
  expect(open()).toBe(true)
  expect(view.setError).toHaveBeenLastCalledWith(t.tooLong)
  expect(fetchImpl).not.toHaveBeenCalled()
  await click()
  expect(open()).toBe(true)
  // Shortening it clears the failure, and the next press saves and closes.
  controller.input('😀'.repeat(300))
  await click()
  expect(open()).toBe(false)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  await vi.runAllTimersAsync()
  // Escape closes even while the failure stands.
  controller.show()
  controller.input('😀'.repeat(301))
  controller.key({ key: 'Escape', isComposing: false })
  expect(open()).toBe(false)
  expect(view.focusTrigger).toHaveBeenCalledOnce()
})

test('F48-AC100: Given a press outside before the first save has answered, when the save fails, then the note stays open; the next press retries and closes it', async () => {
  const { controller, doc, open, view, fetchImpl } = editor()
  controller.connect()
  const click = async () => {
    ;['pointerdown', 'pointerup', 'click'].forEach((name) =>
      doc.dispatchEvent(new Event(name)),
    )
    await vi.advanceTimersByTimeAsync(0)
  }
  fetchImpl.mockRejectedValueOnce(new TypeError('offline'))
  controller.show()
  controller.input('typed')
  // Pressed inside the debounce, so no failure has been seen yet.
  await click()
  expect(open()).toBe(true)
  expect(view.setError).toHaveBeenLastCalledWith(t.changeError)
  await click()
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  expect(open()).toBe(false)
  await vi.runAllTimersAsync()
})

test('F48-AC100: Given a retry waiting to close the note, when the writer edits or presses inside, then the note stays open', async () => {
  const { controller, doc, open, within, fetchImpl } = editor()
  controller.connect()
  const click = async () => {
    ;['pointerdown', 'pointerup', 'click'].forEach((name) =>
      doc.dispatchEvent(new Event(name)),
    )
    await vi.advanceTimersByTimeAsync(0)
  }
  let answer: (response: Response) => void = () => {}
  fetchImpl.mockRejectedValueOnce(new TypeError('offline'))
  controller.show()
  controller.input('typed')
  await click()
  expect(open()).toBe(true)
  fetchImpl.mockImplementationOnce(
    () => new Promise<Response>((resolve) => (answer = resolve)),
  )
  await click()
  // Back inside without typing, before the retry answers.
  within(true)
  doc.dispatchEvent(new Event('pointerdown'))
  answer(saved())
  await vi.advanceTimersByTimeAsync(0)
  expect(open()).toBe(true)
  within(false)
  controller.input('typed more')
  await vi.runAllTimersAsync()
  expect(open()).toBe(true)
})

test.each(['pagehide', 'visibilitychange'])(
  '%s flushes a pending edit before debounce',
  async (event) => {
    const { controller, fetchImpl, page, doc } = editor()
    const disconnect = controller.connect()
    controller.input('pending')
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(fetchImpl).not.toHaveBeenCalled()
    doc.visibilityState = 'hidden'
    const target = event === 'pagehide' ? page : doc
    target.dispatchEvent(new Event(event))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(700)
    disconnect?.()
    controller.input('next')
    target.dispatchEvent(new Event(event))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  },
)

test('An overlong memo stays local and can be shortened to the Unicode limit', async () => {
  const { controller, view, fetchImpl } = editor()
  controller.input('😀'.repeat(301))
  await controller.flush()
  expect(view.setError).toHaveBeenLastCalledWith(t.tooLong)
  expect(fetchImpl).not.toHaveBeenCalled()
  controller.input('😀'.repeat(300))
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

test('F48-AC100: Given a memo that grew past forty characters, when editing ends, then the note keeps its room, until the list is as wide as another screen', async () => {
  const { controller, entry, page } = editor()
  const disconnect = controller.connect()
  controller.show()
  controller.input('x'.repeat(41))
  controller.close()
  page.dispatchEvent(new Event('resize'))
  expect(entry.toggleAttribute).not.toHaveBeenCalled()
  // Written again, it is as large as what the list shows, not as what is written.
  controller.show()
  controller.input('short')
  page.innerWidth = 844
  page.dispatchEvent(new Event('resize'))
  expect(entry.toggleAttribute).toHaveBeenCalledExactlyOnceWith(
    'data-long',
    true,
  )
  controller.close()
  page.innerWidth = 390
  page.dispatchEvent(new Event('resize'))
  expect(entry.toggleAttribute).toHaveBeenLastCalledWith('data-long', false)
  expect(entry.style.removeProperty).toHaveBeenCalledWith('min-height')
  disconnect?.()
  await vi.runAllTimersAsync()
})

test('F48-AC78: Memo and color handlers work before refs attach and with missing descendants', async () => {
  const { controller, entry, field, root, view } = editor(false)
  controller.show()
  controller.selectColor(new Event('change'), 'red')
  controller.close()
  controller.rootRef({
    closest: () => null,
    querySelector: () => null,
  } as unknown as HTMLElement)
  controller.show()
  controller.choose('green')
  controller.close()
  controller.rootRef(root as unknown as HTMLElement)
  controller.memoInput({ target: { value: 'updated' } } as unknown as Event)
  controller.show()
  expect(field.value).toBe('updated')
  expect(field.setSelectionRange).toHaveBeenCalledWith(7, 7)
  expect(view.focusMemo).toHaveBeenCalledOnce()
  controller.choose('red')
  expect(entry.dataset.color).toBe('red')
  await vi.runAllTimersAsync()
})

test('Mounting without a window skips page listeners', () => {
  const { controller, doc } = editor(false, false)
  const listen = vi.spyOn(doc, 'addEventListener')
  expect(controller.connect()).toBeUndefined()
  expect(listen).not.toHaveBeenCalled()
})

test('Given a PATCH in flight and a newer draft, deletion stops further writes until undo', async () => {
  const { controller, fetchImpl, open, page, view } = editor()
  controller.connect()
  controller.show()
  const saving = Promise.withResolvers<Response>()
  fetchImpl.mockReturnValueOnce(saving.promise)
  controller.input('first')
  const flush = controller.flush()
  controller.input('latest')
  const restore = controller.hideForDelete()
  page.dispatchEvent(new Event('pagehide'))
  expect(open()).toBe(false)
  saving.resolve(saved())
  await flush
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(view.setError).not.toHaveBeenCalledWith(t.changeError)
  restore()
  await vi.advanceTimersByTimeAsync(0)
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  expect(fetchImpl.mock.lastCall?.[1]?.body).toBe('{"note":"latest"}')
})

test('Given a list entry, removing it queues its own id and page and undo reveals the same element', () => {
  const { controller, entry } = editor()
  const enqueue = vi.fn<Parameters<typeof controller.remove>[0]>()
  controller.remove(enqueue)
  controller.remove(enqueue)
  expect(entry.hidden).toBe(true)
  expect(enqueue).toHaveBeenCalledOnce()
  const [pending] = enqueue.mock.calls[0]
  expect(pending).toMatchObject({ id: 'note/1', page: null })
  pending.restore()
  expect(entry.hidden).toBe(false)
})

test('F48-AC77: Given a note in preview, when a menu color is selected, then its fold takes the color, which is saved in preview', async () => {
  const { controller, entry, fetchImpl, view, open } = editor()
  controller.selectColor(new Event('click'), 'red')
  await vi.runAllTimersAsync()
  expect(entry.dataset.color).toBe('red')
  expect(fetchImpl.mock.calls[0][1]?.body).toBe('{"color":"red"}')
  expect(open()).toBe(false)
  expect(view.focusMemo).not.toHaveBeenCalled()
})

test('A failed preview color returns to the last saved color, including on the next flush', async () => {
  const { controller, view, entry, fetchImpl } = editor()
  controller.choose('red')
  await vi.runAllTimersAsync()
  fetchImpl.mockResolvedValueOnce(new Response(null, { status: 500 }))
  controller.choose('navy')
  expect(entry.dataset.color).toBe('navy')
  await vi.runAllTimersAsync()
  expect(entry.dataset.color).toBe('red')
  expect(view.setError).toHaveBeenLastCalledWith(t.changeError)
  await controller.flush()
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})
