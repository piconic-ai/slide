import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  articleEditorSession,
  articleSaveFields,
  editorControls,
} from './editor-session-client'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function setup(value = 'original', wide = true) {
  const display = Object.assign(new EventTarget(), { matches: wide })
  const fetch = vi.fn<typeof globalThis.fetch>()
  const win = Object.assign(new EventTarget(), {
    fetch,
    matchMedia: vi.fn(() => display),
  })
  vi.stubGlobal('window', win)
  const fields = {
    box: { value, defaultValue: 'original' },
    revision: { value: '1' },
    pane: { innerHTML: 'first preview' },
  }
  const pending = vi.fn()
  const write = vi.fn(async () => ({ revision: 2, savedAt: 10, pending: true }))
  const session = articleEditorSession(
    fields,
    '/my/slides/article/article/render',
    {
      lang: 'en',
      stale: false,
      unsaved: false,
      pending,
      say: vi.fn(),
      write,
    },
  )
  function type(text: string) {
    fields.box.value = text
    session.changed()
  }
  function resize(matches: boolean) {
    display.matches = matches
    display.dispatchEvent(new Event('change'))
  }
  function leave() {
    const event = new Event('beforeunload', { cancelable: true })
    Object.defineProperty(event, 'returnValue', { value: '', writable: true })
    win.dispatchEvent(event)
    return event.defaultPrevented
  }
  return {
    display,
    fields,
    session,
    fetch,
    pending,
    write,
    type,
    resize,
    leave,
    win,
  }
}

test('Given the editor form, when restoring browser input before mount, then preview and autosave use the restored value and update the revision', async () => {
  const e = setup('restored & draft')
  const { box, revision, pane } = e.fields
  const controls = editorControls({
    querySelector: (selector: string) =>
      ({
        'textarea[name=body]': box,
        'input[name=revision]': revision,
        '[data-article-pane]': pane,
      })[selector],
  } as HTMLElement)
  expect(articleSaveFields(controls).get('revision')).toBe('1')
  expect(e.leave()).toBe(true)
  e.fetch.mockResolvedValue(new Response('<p>restored</p>'))
  await vi.advanceTimersByTimeAsync(400)
  const [path, options] = e.fetch.mock.calls[0]!
  expect(path).toBe('/my/slides/article/article/render')
  expect(options?.method).toBe('POST')
  expect((options?.body as URLSearchParams).get('body')).toBe(box.value)
  expect(pane.innerHTML).toBe('<p>restored</p>')
  await vi.advanceTimersByTimeAsync(1100)
  expect(revision.value).toBe('2')
  expect(e.pending).toHaveBeenCalledExactlyOnceWith(true)
  expect(e.leave()).toBe(false)
  e.session.dispose()
})

test('Given a new input before a pending response arrives, when the old response settles, then the old preview never appears even during debounce', async () => {
  const e = setup()
  const slow = Promise.withResolvers<Response>()
  e.fetch
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValue(new Response('latest'))
  e.type('old')
  await vi.advanceTimersByTimeAsync(400)
  const signal = e.fetch.mock.calls[0]![1]!.signal!
  e.type('latest')
  expect(signal.aborted).toBe(true)
  slow.resolve(new Response('obsolete'))
  await vi.advanceTimersByTimeAsync(399)
  expect(e.fields.pane.innerHTML).toBe('first preview')
  await vi.advanceTimersByTimeAsync(1)
  expect(e.fields.pane.innerHTML).toBe('latest')
  e.session.dispose()
})

test.each(['resize', 'dispose'] as const)(
  'Given a preview body still loading, when the editor receives %s, then late content is discarded',
  async (change) => {
    const e = setup('original', false)
    e.type('changed')
    await vi.advanceTimersByTimeAsync(400)
    expect(e.fetch).not.toHaveBeenCalled()
    const slow = Promise.withResolvers<string>()
    const response = new Response()
    const read = vi.spyOn(response, 'text').mockReturnValue(slow.promise)
    e.fetch.mockResolvedValueOnce(response)
    e.resize(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledOnce()
    if (change === 'resize') e.resize(false)
    else e.session.dispose()
    expect(e.fetch.mock.calls[0]![1]!.signal!.aborted).toBe(true)
    slow.resolve('obsolete')
    await vi.advanceTimersByTimeAsync(0)
    expect(e.fields.pane.innerHTML).toBe('first preview')
    if (change === 'resize') e.session.dispose()
    expect(e.leave()).toBe(false)
    e.resize(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(e.fetch).toHaveBeenCalledTimes(1)
    expect(e.write).not.toHaveBeenCalled()
  },
)

test('Given a failed preview or network error, when the author types again, then the last good preview remains until a successful response', async () => {
  const e = setup()
  e.fetch
    .mockResolvedValueOnce(new Response('wrong', { status: 500 }))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response('recovered'))
  for (const text of ['one', 'two', 'three']) {
    e.type(text)
    await vi.advanceTimersByTimeAsync(400)
    expect(e.fields.pane.innerHTML).toBe(
      text === 'three' ? 'recovered' : 'first preview',
    )
  }
  e.session.dispose()
})
