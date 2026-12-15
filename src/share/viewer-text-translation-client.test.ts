import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerText } from './viewer-text-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const title = '星空'
const suffix = ' - @owner - slide.community'
const translated = '<b>Stars</b>'
const success = { translated: true, texts: [translated] }

function setup() {
  vi.useFakeTimers()
  const reply = Promise.withResolvers<Response>()
  const send = vi.fn(() => reply.promise)
  vi.stubGlobal('fetch', send)
  vi.stubGlobal('document', { title: title + suffix })
  const source = createTranslationSource('/translate', 'en')
  const choice = createTranslationChoice()
  const heading = {
    textContent: title,
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ height: 67.1875 }),
    held: true,
    removeAttribute() {
      this.held = false
    },
    toggleAttribute(_name: string, held: boolean) {
      this.held = held
    },
  }
  const viewer = {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelector: (selector: string) =>
      heading.held && selector.startsWith('.viewer-title h1') ? heading : null,
  } as unknown as Element
  const start = () =>
    watchViewerText(viewer, {
      source,
      choice,
      caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
      target: 'en',
    })
  const finish = async (response: Response) => {
    reply.resolve(response)
    await vi.advanceTimersByTimeAsync(0)
  }
  const read = () => [heading.textContent, document.title, heading.held]
  return { source, choice, heading, start, finish, send, read }
}

test('F50-AC99 F50-AC111 F50-AC115 F50-AC116 F50-AC117 F50-AC119: Given a pending page with the same text, When switching the shared choice, Then both titles reuse one literal answer and the heading reserves its original height', async () => {
  const { source, choice, start, finish, send, read, heading } = setup()
  const pending = source.get([title])
  start()
  vi.advanceTimersByTime(2000)
  expect(read()).toEqual([title, title + suffix, true])
  await finish(Response.json(success))
  await pending
  expect(read()).toEqual([translated, translated + suffix, false])
  expect(heading.style.minHeight).toBe('67.1875px')
  expect(choice.read().kind).toBe('auto-seen')
  choice.dispatch({ kind: 'original' })
  expect(read()).toEqual([title, title + suffix, false])
  expect(heading.style.minHeight).toBe('')
  choice.dispatch({ kind: 'auto' })
  expect(read()).toEqual([translated, translated + suffix, false])
  expect(send).toHaveBeenCalledTimes(1)
})

test('F50-AC112 F50-AC113: Given a slow answer, When another frame shows a translation, Then the original returns at four seconds and a late answer still applies', async () => {
  const { start, choice, read, finish } = setup()
  start()
  vi.advanceTimersByTime(3999)
  choice.dispatch({ kind: 'shown' })
  expect(read()).toEqual([title, title + suffix, true])
  vi.advanceTimersByTime(1)
  expect(read()).toEqual([title, title + suffix, false])
  await finish(Response.json(success))
  expect(read()).toEqual([translated, translated + suffix, false])
})

test.each(['original', 'disposed', 'changed'])(
  'F50-AC113 F50-AC116: Given a pending answer, When the viewer becomes %s, Then the old translation cannot overwrite either title',
  async (event) => {
    const { start, choice, heading, finish, read } = setup()
    const stop = start()
    if (event === 'original') choice.dispatch({ kind: 'original' })
    if (event === 'disposed') stop?.()
    if (event === 'changed') heading.textContent = '月'
    await finish(Response.json(success))
    expect(read()).toEqual([
      event === 'changed' ? '月' : title,
      title + suffix,
      false,
    ])
  },
)

test.each([
  () => Response.error(),
  () => new Response(null, { status: 413 }),
  () => Response.json({ translated: false }),
  () => Response.json({ translated: true, texts: [''] }),
  () => Response.json({ translated: true, texts: ['a', 'b'] }),
])(
  'F50-AC114: Given failure or an invalid answer #%#, When it arrives, Then the original is immediately visible',
  async (response) => {
    const { start, finish, read } = setup()
    start()
    await finish(response())
    expect(read()).toEqual([title, title + suffix, false])
  },
)

test('F50-AC121: Given no eligible heading, When starting a viewer, Then no request runs even with a cached answer', async () => {
  const { heading, start, send, source, finish, read } = setup()
  const pending = source.get([title])
  await finish(Response.json(success))
  await pending
  send.mockClear()
  heading.held = false
  start()
  expect(send).not.toHaveBeenCalled()
  expect(read()).toEqual([title, title + suffix, false])
})

test('F50-AC118: Given the original choice, When the view reopens and then reloads, Then only the new viewer requests a translation', () => {
  const { choice, start, send, read } = setup()
  choice.dispatch({ kind: 'original' })
  start()?.()
  expect(read()).toEqual([title, title + suffix, false])
  expect(send).not.toHaveBeenCalled()
  const fresh = setup()
  fresh.start()?.()
  expect(fresh.send).toHaveBeenCalledTimes(1)
})

test('F50-AC99: Given a saved answer for a different title, When a new title opens, Then the viewer requests the new text', async () => {
  const { source, start, finish, send } = setup()
  const pending = source.get(['月'])
  await finish(Response.json(success))
  await pending
  send.mockResolvedValueOnce(Response.json(success))
  start()
  await vi.advanceTimersByTimeAsync(0)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenLastCalledWith(
    '/translate',
    expect.objectContaining({
      body: JSON.stringify({ target: 'en', texts: [title] }),
    }),
  )
})
