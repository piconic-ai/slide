import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationSource } from './viewer-translation-source-client'

function viewer() {
  const close = new AbortController()
  const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }
  const source = createTranslationSource('/translate', 'en', {
    caps,
    signal: close.signal,
  })
  const frames = new Map<number, () => void>()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    frames.set(++id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n))
  function paint() {
    for (const [n, fn] of [...frames]) {
      frames.delete(n)
      fn()
    }
  }
  const gate = Promise.withResolvers<Response>()
  const fetch = vi.fn((_url: string, _init: RequestInit) => gate.promise)
  vi.stubGlobal('fetch', fetch)
  function queue(page: number, beforeSend: () => boolean) {
    const texts = ['空' + page]
    return source.page(page, texts, 'visible', {
      normalized: texts,
      beforeSend,
    })
  }
  return { queue, paint, fetch, gate, close }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('Given no batch in flight, When a check subscribes another queued page and returns false, Then the new page is checked before anything is sent', async () => {
  const { queue, paint, fetch } = viewer()
  const check = vi.fn(() => false)
  const first = queue(1, () => {
    void queue(2, check)
    return false
  })
  paint()
  expect(check).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
  expect(await first).toBeNull()
})

test('Given nested subscriptions, When the final check passes, Then the same paint sends only that page after checking each token once', async () => {
  const { queue, paint, fetch, gate } = viewer()
  const final = vi.fn(() => true)
  const middle = vi.fn(() => {
    void queue(3, final)
    return false
  })
  const first = queue(1, () => {
    void queue(2, middle)
    return false
  })
  paint()
  expect(middle).toHaveBeenCalledOnce()
  expect(final).toHaveBeenCalledOnce()
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).pages).toEqual([
    { page: 3, texts: ['空3'] },
  ])
  gate.resolve(new Response(null, { status: 429 }))
  expect(await first).toBeNull()
})

test('Given a check that keeps adding work, When the check budget runs out, Then checked work proceeds and unchecked work waits for the next paint', async () => {
  const { queue, paint, fetch, gate, close } = viewer()
  const valid = vi.fn(() => true)
  const live = queue(1, valid)
  let count = 0
  function add() {
    // Keep a regression from hanging the runner if the bound disappears.
    if (++count < 500) void queue(2, add)
    return false
  }
  void queue(2, add)
  paint()
  expect(count).toBeGreaterThan(1)
  expect(count).toBeLessThan(500)
  expect(valid).toHaveBeenCalledOnce()
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).pages).toEqual([
    { page: 1, texts: ['空1'] },
  ])
  const checked = count
  paint()
  expect(count).toBeGreaterThan(checked)
  expect(fetch).toHaveBeenCalledOnce()
  gate.resolve(new Response(null, { status: 429 }))
  await live
  close.abort()
})

test('Given a 404 with deferred checks, When a later check adds a rejected page, Then it cannot bypass checks through the legacy endpoint', async () => {
  const { queue, paint, gate, fetch } = viewer()
  const pending = queue(1, () => true)
  paint()
  const reject = vi.fn(() => false)
  let remaining = 500
  function add() {
    if (--remaining > 0) void queue(2, add)
    else void queue(3, reject)
    return false
  }
  void queue(2, add)
  gate.resolve(new Response(null, { status: 404 }))
  expect(await pending).toBeNull()
  expect(reject).not.toHaveBeenCalled()
  remaining = 1
  paint()
  expect(reject).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledOnce()
})
