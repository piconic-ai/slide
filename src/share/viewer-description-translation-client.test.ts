import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerText } from './viewer-text-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const original = '冬の夜空。\n星を見る。'
const translated = '<b>Stargazing</b>'
const suffix = ' - @owner - slide.community'
const success = (text: string) =>
  Response.json({ translated: true, texts: [text] })

function node(textContent: string) {
  return {
    textContent,
    /** Whether the page says that a translation of it is worth asking for. */
    asks: true,
    dataset: {},
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ height: 48 }),
  }
}

function setup(title = '星', description = original) {
  vi.useFakeTimers()
  const heading = node(title)
  const paragraph = node(description)
  const titleReply = Promise.withResolvers<Response>()
  const reply = Promise.withResolvers<Response>()
  const send = vi.fn((_url: string, init: RequestInit) => {
    const { texts } = JSON.parse(String(init.body))
    return texts[0] === title ? titleReply.promise : reply.promise
  })
  vi.stubGlobal('fetch', send)
  vi.stubGlobal('document', { title: title + suffix })
  const viewer = {
    isConnected: true,
    contains: (el: unknown) => el === heading || el === paragraph,
    querySelector(selector: string) {
      const el = selector.includes('viewer-description') ? paragraph : heading
      return el.asks ? el : null
    },
  } as unknown as Element
  const choice = createTranslationChoice()
  const source = createTranslationSource('/translate', 'en')
  const start = () =>
    watchViewerText(viewer, {
      choice,
      source,
      target: 'en',
      caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
    })
  const finish = async (response: Response) => {
    reply.resolve(response)
    await vi.advanceTimersByTimeAsync(0)
  }
  return { start, heading, paragraph, titleReply, finish, choice, source, send }
}

test('F50-AC100 F50-AC115 F50-AC116 F50-AC117 F50-AC119 F50-AC289: Given two pending requests, When the description arrives first, Then it switches independently and both follow the shared choice', async () => {
  const { start, heading, paragraph, titleReply, finish, choice, send } =
    setup()
  start()
  vi.advanceTimersByTime(5000)
  expect(paragraph.textContent).toBe(original)
  await finish(success(translated))
  expect(paragraph).toMatchObject({
    textContent: translated,
    style: { minHeight: '48px' },
  })
  expect(heading.textContent).toBe('星')
  expect(document.title).toBe('星' + suffix)
  expect(choice.read().kind).toBe('auto-seen')
  titleReply.resolve(success('Star'))
  await vi.advanceTimersByTimeAsync(0)
  expect(document.title).toBe('Star' + suffix)
  choice.dispatch({ kind: 'original' })
  expect(paragraph.textContent).toBe(original)
  expect(paragraph.style.minHeight).toBe('')
  expect(heading.textContent).toBe('星')
  choice.dispatch({ kind: 'auto' })
  expect(paragraph.textContent).toBe(translated)
  expect(heading.textContent).toBe('Star')
  expect(send).toHaveBeenCalledTimes(2)
})

test.each(['original', 'disposed', 'changed'])(
  'F50-AC113 F50-AC116: Given a pending description, When the viewer becomes %s, Then the late answer cannot overwrite the text',
  async (event) => {
    const { start, paragraph, choice, finish } = setup()
    const stop = start()
    if (event === 'original') choice.dispatch({ kind: 'original' })
    if (event === 'disposed') stop()
    if (event === 'changed') paragraph.textContent = '月'
    await finish(success(translated))
    expect(paragraph.textContent).toBe(event === 'changed' ? '月' : original)
  },
)

test.each([
  () => Response.error(),
  () => new Response(null, { status: 413 }),
  () => Response.json({ translated: false }),
  () => success('  '),
  () => Response.json({ translated: true, texts: ['A', 'B'] }),
])(
  'F50-AC114 F50-AC289: Given an unsuccessful reply #%#, When it arrives, Then the description stays in its own words',
  async (response) => {
    const { start, paragraph, finish } = setup()
    start()
    await finish(response())
    expect(paragraph.textContent).toBe(original)
  },
)

test('F50-AC100 F50-AC101: Given no eligible heading, When the description arrives, Then it is translated alone without touching the tab', async () => {
  const { start, heading, paragraph, finish, send } = setup('Stars')
  heading.asks = false
  start()
  await finish(success(translated))
  expect(send).toHaveBeenCalledTimes(1)
  expect(paragraph.textContent).toBe(translated)
  expect(document.title).toBe('Stars' + suffix)
})

test('F50-AC100: Given identical raw texts, When the shared answer arrives, Then one request translates both fields', async () => {
  const { start, paragraph, titleReply, send, heading } = setup('星', '星')
  start()
  titleReply.resolve(success('Star'))
  await vi.advanceTimersByTimeAsync(0)
  expect(send).toHaveBeenCalledTimes(1)
  expect([heading.textContent, paragraph.textContent]).toEqual(['Star', 'Star'])
})

test('F50-AC118: Given the original choice, When reopening and then reloading, Then only the fresh viewer requests the description', () => {
  const { start, choice, send, paragraph } = setup()
  choice.dispatch({ kind: 'original' })
  start()()
  expect(paragraph.textContent).toBe(original)
  expect(send).not.toHaveBeenCalled()
  const fresh = setup()
  fresh.start()()
  expect(fresh.send).toHaveBeenCalledTimes(2)
})

test('F50-AC102: Given unmarked elements and a cached description, When the viewer starts, Then neither text changes and no request runs', async () => {
  const { start, source, finish, send, paragraph, heading } = setup()
  const pending = source.get([original])
  await finish(success(translated))
  await pending
  send.mockClear()
  paragraph.asks = false
  heading.asks = false
  start()
  expect(send).not.toHaveBeenCalled()
  expect(heading.textContent).toBe('星')
  expect(paragraph.textContent).toBe(original)
})
