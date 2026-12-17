import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerTranslation } from './viewer-translation-client'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'
import { watchPrefetch } from './viewer-translation-prefetch-client'

vi.mock('./viewer-translation-prefetch-client', { spy: true })

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const origin = 'https://slides.example'

function view() {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      fullscreenElement: null,
      documentElement: { classList: { contains: () => false } },
    }),
  )
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const marks = new Set([HOLD_ATTRIBUTE])
  const post = vi.fn()
  const frame = Object.assign(new EventTarget(), {
    src: origin + '/deck',
    dataset: { origin },
    isConnected: true,
    contentWindow: { postMessage: post },
    hasAttribute: (name: string) => marks.has(name),
    toggleAttribute(name: string, on: boolean) {
      if (on) marks.add(name)
      else marks.delete(name)
      return on
    },
  })
  let paused = false
  const choice = createTranslationChoice()
  const answer = Promise.withResolvers<readonly string[] | null>()
  const get = vi.fn(() => answer.promise)
  const source = { answered: () => undefined, get, page: get }
  const onShown = vi.fn()
  const onWaiting = vi.fn()
  const controls = watchViewerTranslation(
    frame as unknown as HTMLIFrameElement,
    {
      choice,
      source,
      target: 'en',
      label: 'Translated',
      caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
      paused: () => paused,
      onShown,
      onWaiting,
    },
  )
  function report(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
      }),
    )
  }
  function page(): string {
    report({ type: 'slide:page', page: 1 })
    return post.mock.lastCall![0].id
  }
  return {
    controls,
    frame,
    choice,
    answer,
    source,
    post,
    onShown,
    onWaiting,
    held: () => marks.has(HOLD_ATTRIBUTE),
    setReading(open: boolean) {
      paused = open
    },
    page,
    text(id: string) {
      report({ type: 'slide:text', page: 1, id, texts: ['こんにちは'] })
    },
    confirm(id: string) {
      report({ type: 'slide:translated', id })
    },
  }
}

test('F50-AC33 F50-AC88: Given a held main frame awaiting text When reading pauses it Then the hold ends and late text cannot reach the service even after resume', () => {
  const v = view()
  const id = v.page()
  expect(v.held()).toBe(true)
  v.setReading(true)
  v.controls.pause()
  expect(v.held()).toBe(false)
  expect(v.onWaiting).toHaveBeenLastCalledWith(false)
  v.text(id)
  v.setReading(false)
  v.controls.resume()
  v.text(id)
  expect(v.source.get).not.toHaveBeenCalled()
  expect(v.held()).toBe(true)
  v.controls.dispose()
})

test('F50-AC88 F50-AC33: Given original stopped prefetch When auto resumes twice Then the same source starts only one replacement watcher and the expected hold returns', () => {
  const v = view()
  expect(watchPrefetch).toHaveBeenCalledOnce()
  v.setReading(true)
  v.controls.pause()
  v.controls.showOriginal()
  v.choice.dispatch({ kind: 'auto' })
  v.setReading(false)
  v.controls.resume()
  v.controls.resume()
  expect(watchPrefetch).toHaveBeenCalledTimes(2)
  expect(vi.mocked(watchPrefetch).mock.calls[1][2].source).toBe(v.source)
  expect(v.held()).toBe(true)
  v.controls.dispose()
})

test.each([{ reply: ['Hello'] }, { reply: null }])(
  'F50-AC88: Given a pending translation When its old result $reply arrives after pause and resume Then the new hold and display stay unchanged',
  async ({ reply }) => {
    const v = view()
    const id = v.page()
    v.text(id)
    expect(v.source.get).toHaveBeenCalledOnce()
    v.setReading(true)
    v.controls.pause()
    v.setReading(false)
    v.controls.resume()
    v.post.mockClear()
    v.answer.resolve(reply)
    await v.answer.promise
    v.confirm(id)
    expect(v.post).not.toHaveBeenCalled()
    expect(v.onShown).not.toHaveBeenCalled()
    expect(v.held()).toBe(true)
    v.controls.dispose()
  },
)

test.each(['child window', 'src'])(
  'F50-AC88: Given a pending translation When the frame changes its %s Then neither the answer nor its confirmation affects the frame',
  async (change) => {
    const v = view()
    const id = v.page()
    v.text(id)
    expect(v.source.get).toHaveBeenCalledOnce()
    v.post.mockClear()
    if (change === 'child window')
      v.frame.contentWindow = { postMessage: vi.fn() }
    else v.frame.src = origin + '/other'
    v.answer.resolve(['Hello'])
    await v.answer.promise
    v.confirm(id)
    expect(v.post).not.toHaveBeenCalled()
    expect(v.frame.contentWindow.postMessage).not.toHaveBeenCalled()
    expect(v.onShown).not.toHaveBeenCalled()
    v.controls.dispose()
  },
)

test('F50-AC88: Given a translation handed to the main frame When its confirmation arrives during reading Then it is discarded and resume asks for the current page again', async () => {
  const v = view()
  const id = v.page()
  v.text(id)
  v.answer.resolve(['Hello'])
  await v.answer.promise
  expect(v.post).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id, texts: ['Hello'] },
    origin,
  )
  v.setReading(true)
  v.post.mockClear()
  v.confirm(id)
  expect(v.onShown).not.toHaveBeenCalled()
  expect(v.post).not.toHaveBeenCalled()
  v.setReading(false)
  v.controls.resume()
  expect(v.post.mock.calls).toEqual([[{ type: 'slide:page-request' }, origin]])
  expect(v.page()).not.toBe(id)
  v.controls.dispose()
})
