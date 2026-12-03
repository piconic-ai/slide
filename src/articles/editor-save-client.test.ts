import { HttpError } from '@barefootjs/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { editorSave } from './editor-save-client'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const saved = { revision: 2, pending: true, savedAt: 100 }

function editor(initial: string | null = '', stale = false) {
  let body = initial ?? 'from preview'
  const write = vi.fn<() => Promise<unknown>>().mockResolvedValue(saved)
  const accept = vi.fn()
  const say = vi.fn()
  const life = editorSave({
    lang: 'en',
    initial: () => initial,
    stale,
    body: () => body,
    write,
    accept,
    say,
  })
  life.start()
  return {
    life,
    write,
    accept,
    say,
    type(next: string) {
      body = next
      life.changed()
    },
    warn() {
      const event = new Event('beforeunload', { cancelable: true })
      // BeforeUnloadEvent.returnValue is writable in the browser.
      Object.defineProperty(event, 'returnValue', { writable: true, value: '' })
      life.warn(event as BeforeUnloadEvent)
      return event.defaultPrevented
    },
  }
}

test('Given a dirty editor, When a malformed successful response arrives, Then it still warns and retries the unchanged input', async () => {
  const e = editor()
  e.write.mockResolvedValueOnce({ revision: '2', pending: false, savedAt: 0 })
  expect(e.warn()).toBe(false)
  e.type('draft')
  await vi.advanceTimersByTimeAsync(1500)
  expect(e.accept).not.toHaveBeenCalled()
  expect(e.warn()).toBe(true)
  expect(e.say).toHaveBeenLastCalledWith('Could not save. Trying again')
  await vi.advanceTimersByTimeAsync(5000)
  expect(e.accept).toHaveBeenCalledWith(saved)
  expect(e.warn()).toBe(false)
  expect(e.say.mock.lastCall?.[0]).toMatch(/^Saved \(/)
})

test.each([401, 404, 409, 400])(
  'Given a %i refusal, When typing continues, Then the editor retains a warning and stops autosaving',
  async (code) => {
    const e = editor(null)
    e.write.mockRejectedValueOnce(new HttpError(code, {}))
    await vi.advanceTimersByTimeAsync(1500)
    const message = e.say.mock.lastCall?.[0]
    e.type('more')
    await vi.advanceTimersByTimeAsync(8000)
    expect(e.write).toHaveBeenCalledTimes(1)
    expect(e.say).toHaveBeenLastCalledWith(message)
    expect(e.warn()).toBe(true)
  },
)

test('Given a too-long refusal, When the writer shortens the text, Then autosave resumes with the latest text', async () => {
  const e = editor(null)
  e.write.mockRejectedValueOnce(new HttpError(400, { error: 'too_long' }))
  await vi.advanceTimersByTimeAsync(1500)
  await vi.advanceTimersByTimeAsync(5000)
  expect(e.write).toHaveBeenCalledTimes(1)
  e.type('short')
  await vi.advanceTimersByTimeAsync(1500)
  expect(e.accept).toHaveBeenCalledWith(saved)
})

test('Given two edits and the first write pending, When the last write completes, Then the form is submitted once with the same button', async () => {
  class Form {
    isConnected = true
    requestSubmit = vi.fn()
  }
  vi.stubGlobal('HTMLFormElement', Form)
  const form = new Form()
  const button = {}
  const submit = {
    target: form,
    submitter: button,
    preventDefault: vi.fn(),
  } as unknown as SubmitEvent
  const e = editor()
  const first = Promise.withResolvers<unknown>()
  e.write.mockReturnValueOnce(first.promise)
  e.type('first')
  await vi.advanceTimersByTimeAsync(1500)
  e.type('second')
  e.life.submit(submit)
  e.life.submit(submit)
  expect(form.requestSubmit).not.toHaveBeenCalled()
  first.resolve({ ...saved, revision: 1 })
  await vi.runAllTimersAsync()
  expect(e.accept.mock.calls.map(([r]) => r.revision)).toEqual([1, 2])
  expect(form.requestSubmit).toHaveBeenCalledExactlyOnceWith(button)
  e.life.submit(submit)
  expect(submit.preventDefault).toHaveBeenCalledTimes(2)
  expect(e.warn()).toBe(false)
})

test('Given a stale form or a disposed editor, When a timer or write finishes, Then no new revision is applied', async () => {
  const stale = editor(null, true)
  expect(stale.say).toHaveBeenLastCalledWith(
    expect.stringContaining('another tab'),
  )
  stale.type('retained')
  await vi.advanceTimersByTimeAsync(1500)
  expect(stale.write).not.toHaveBeenCalled()
  const e = editor(null)
  const delayed = Promise.withResolvers<unknown>()
  e.write.mockReturnValueOnce(delayed.promise)
  await vi.advanceTimersByTimeAsync(1500)
  e.life.dispose()
  delayed.resolve(saved)
  await vi.runAllTimersAsync()
  expect(e.accept).not.toHaveBeenCalled()
})

test('Given an edit undone before the debounce expires, When the save timer runs, Then no write or leave warning is needed', async () => {
  const e = editor('original')
  e.type('changed')
  e.type('original')
  await vi.advanceTimersByTimeAsync(1500)
  expect(e.write).not.toHaveBeenCalled()
  expect(e.warn()).toBe(false)
})
