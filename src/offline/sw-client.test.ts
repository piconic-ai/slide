import { afterEach, expect, test, vi } from 'vitest'
import { KEEP_MESSAGE, VERSION_WORKER_PATH } from './limits'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

test('F37-AC17: Given one stored image and one failed fetch, When the version worker handles the batch, Then it acknowledges both counts on the supplied port', async () => {
  const origin = 'https://d-1.example'
  const put = vi.fn()
  const fetch = vi.fn(async (request: Request) => {
    if (new URL(request.url).pathname === '/missing.svg') {
      throw new TypeError('Connection closed')
    }
    return Object.defineProperty(new Response('image'), 'type', {
      value: 'basic',
    })
  })
  const scope = Object.assign(new EventTarget(), {
    location: new URL(VERSION_WORKER_PATH, origin),
    caches: { open: async () => ({ put }) },
    fetch,
  })
  vi.stubGlobal('self', scope)
  await import('./sw-client')

  const channel = new MessageChannel()
  const received = new Promise((resolve) => {
    channel.port1.onmessage = (event) => resolve(event.data)
  })
  const writes: Promise<unknown>[] = []
  const good = origin + '/good.svg'
  const missing = origin + '/missing.svg'
  try {
    scope.dispatchEvent(
      Object.assign(new Event('message'), {
        data: { type: KEEP_MESSAGE, urls: [good, missing, good, null] },
        ports: [channel.port2],
        waitUntil: (work: Promise<unknown>) => writes.push(work),
      }),
    )
    await Promise.all(writes)
    expect(await received).toEqual({ kept: 1, failed: 1 })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(put.mock.calls.map(([url]) => url)).toEqual([good])
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
})
