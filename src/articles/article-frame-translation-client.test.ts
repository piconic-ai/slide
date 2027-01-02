import { afterEach, expect, test, vi } from 'vitest'
import type { TranslationChoice } from '../share/translation-choice'
import { watchArticleFrameTranslation } from './article-frame-translation-client'

const origin = 'https://d-public.example'
const caps = { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 }
afterEach(() => vi.unstubAllGlobals())

function embed(page: number) {
  const postMessage = vi.fn()
  const contentWindow = { postMessage }
  const frame = Object.assign(new EventTarget(), {
    isConnected: true,
    src: origin + '/#' + page,
    contentWindow,
  })
  const box = {
    dataset: { articleFrame: origin, articleFramePage: String(page) },
    querySelector: () => frame,
  }
  function send(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        source: contentWindow,
        origin,
        data,
      }),
    )
  }
  function extract() {
    send({ type: 'slide:page', page })
    const [message, destination] = postMessage.mock.calls.at(-1)!
    expect(destination).toBe(origin)
    expect(message).toEqual({
      type: 'slide:text-request',
      id: expect.any(String),
    })
    const { id } = message
    send({ type: 'slide:text', id, page, texts: ['文' + page] })
    return id
  }
  return { frame, box, extract, postMessage, send }
}

function setup(...items: ReturnType<typeof embed>[]) {
  const boxes = items.map((item) => item.box)
  const viewer = Object.assign(new EventTarget() as Element, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    querySelector: () => ({ src: origin + '/' }),
    querySelectorAll: () => boxes,
    contains: (box: (typeof boxes)[number]) => boxes.includes(box),
  })
  let sync = () => {}
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        sync = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  let value: TranslationChoice = { kind: 'auto-unseen' }
  let notify: (state: TranslationChoice) => void = () => {}
  const unsubscribe = vi.fn()
  const choice = {
    read: () => value,
    subscribe(listener: typeof notify) {
      notify = listener
      return unsubscribe
    },
  }
  function select(state: TranslationChoice) {
    value = state
    notify(value)
  }
  const first = Promise.withResolvers<string[]>()
  const second = Promise.withResolvers<string[]>()
  const gates = [first, second]
  const source = {
    answered: vi.fn(() => undefined),
    get: vi.fn(() => gates.shift()!.promise),
  }
  const stop = watchArticleFrameTranslation(viewer, {
    source,
    choice,
    caps,
    target: 'en',
  })
  return { boxes, sync, select, unsubscribe, source, first, second, stop }
}

test('F50-AC206: Given two frames, When answers arrive in reverse order, Then each frame translates once on arrival', async () => {
  const a = embed(1)
  const b = embed(2)
  const { first, second, select, source, stop } = setup(a, b)
  const ids = [a.extract(), b.extract()]
  select({ kind: 'auto-seen' })
  second.resolve(['Two'])
  await second.promise
  expect(a.postMessage).toHaveBeenCalledTimes(2)
  expect(b.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: ids[1], texts: ['Two'] },
    origin,
  )
  first.resolve(['One'])
  await first.promise
  expect(a.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: ids[0], texts: ['One'] },
    origin,
  )
  for (const [i, item] of [a, b].entries()) {
    item.send({ type: 'slide:translated', id: ids[i] })
    item.send({ type: 'slide:page', page: i + 1 })
    expect(item.postMessage).toHaveBeenCalledTimes(3)
  }
  expect(source.get).toHaveBeenCalledTimes(2)
  stop()
})

test('F50-AC213: Given original was selected, When a late answer and a new frame arrive, Then both stay original until automatic translation resumes', async () => {
  const a = embed(1)
  const b = embed(2)
  const { first, boxes, sync, select, unsubscribe, stop } = setup(a, b)
  a.extract()
  select({ kind: 'original', wasSeen: true })
  const c = embed(1)
  boxes[0] = c.box
  sync()
  a.frame.dispatchEvent(new Event('load'))
  first.resolve(['Late'])
  await first.promise
  for (const item of [a, b, c]) {
    item.send({ type: 'slide:page', page: 1 })
    expect(item.postMessage).toHaveBeenLastCalledWith(
      { type: 'slide:original' },
      origin,
    )
  }
  select({ kind: 'auto-seen' })
  expect(c.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:page-request' },
    origin,
  )
  expect(a.postMessage).toHaveBeenCalledTimes(3)
  stop()
  expect(unsubscribe).toHaveBeenCalledOnce()
  c.frame.dispatchEvent(new Event('load'))
  expect(c.postMessage).toHaveBeenCalledTimes(2)
})
