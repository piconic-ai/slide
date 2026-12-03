import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { startFrame } from './frame-client'
import { KEEP_URL_LIMIT, STORED_AT_HEADER } from './limits'

const version = 'https://d-1.example/'
const page = new EventTarget()
const worker = Object.assign(new EventTarget(), {
  state: 'activated',
  postMessage: vi.fn((_request: unknown, _ports: MessagePort[]) => {}),
})
const image = version + 'image.svg'
let resources: string[]
let top: Response | undefined

beforeEach(() => {
  top = undefined
  resources = [image]
  vi.useFakeTimers()
  worker.state = 'activated'
  worker.postMessage.mockClear()
  const cache = {
    open: async () => ({
      match: async () => top,
      keys: async () => (top ? [new Request(version)] : []),
    }),
  }
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(() =>
    resources.map((name) => ({ name }) as PerformanceEntry),
  )
  vi.stubGlobal('window', Object.assign(page, { caches: cache }))
  vi.stubGlobal('location', new URL(version))
  vi.stubGlobal('caches', cache)
  vi.stubGlobal('navigator', {
    serviceWorker: {
      register: async () => {},
      ready: Promise.resolve({ active: worker }),
    },
  })
})
afterEach(() => {
  page.dispatchEvent(new Event('pagehide'))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F37-AC1: Given two registration requests, When the same batch succeeds after fifteen seconds, Then both report stored after the acknowledgement', async () => {
  top = new Response('unstamped')
  const first = startFrame()
  const second = startFrame()
  await vi.advanceTimersByTimeAsync(16_500)
  expect(worker.postMessage).toHaveBeenCalledTimes(1)
  top = new Response('', { headers: { [STORED_AT_HEADER]: '1000' } })
  const port = worker.postMessage.mock.calls[0]![1][0]!
  port.postMessage({ kept: 2, failed: 0 })
  expect(await Promise.all([first, second])).toEqual(['stored', 'stored'])
  port.close()
})

test('F37-AC17: Given a cached top page, When another requested file failed, Then the frame reports unsupported', async () => {
  const result = startFrame()
  await vi.advanceTimersByTimeAsync(0)
  top = new Response('', { headers: { [STORED_AT_HEADER]: '1000' } })
  const port = worker.postMessage.mock.calls[0]![1][0]!
  port.postMessage({ kept: 1, failed: 1 })
  expect(await result).toBe('unsupported')
  port.close()
  const retry = startFrame()
  await vi.advanceTimersByTimeAsync(0)
  expect(worker.postMessage.mock.calls[1]![0]).toMatchObject({ urls: [image] })
  const retryPort = worker.postMessage.mock.calls[1]![1][0]!
  retryPort.postMessage({ kept: 1, failed: 0 })
  expect(await retry).toBe('stored')
  retryPort.close()
})

test('F37-AC1: Given registration is pending, When the load request discovers another asset, Then both wait for that asset as well', async () => {
  const first = startFrame()
  await vi.advanceTimersByTimeAsync(0)
  const later = version + 'later.css'
  resources.push(later)
  const second = startFrame()
  const firstPort = worker.postMessage.mock.calls[0]![1][0]!
  top = new Response('', { headers: { [STORED_AT_HEADER]: '1000' } })
  firstPort.postMessage({ kept: 2, failed: 0 })
  await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledTimes(2))
  expect(worker.postMessage.mock.calls[1]![0]).toMatchObject({ urls: [later] })
  const laterPort = worker.postMessage.mock.calls[1]![1][0]!
  laterPort.postMessage({ kept: 0, failed: 1 })
  expect(await Promise.all([first, second])).toEqual([
    'unsupported',
    'unsupported',
  ])
  firstPort.close()
  laterPort.close()
})

test('F37-AC1: When the frame has more loaded files than one worker message accepts, Then the remaining files get their own acknowledgement', async () => {
  resources = Array.from(
    { length: KEEP_URL_LIMIT },
    (_, index) => version + 'image-' + index,
  )
  const result = startFrame()
  await vi.advanceTimersByTimeAsync(0)
  const [message, ports] = worker.postMessage.mock.calls[0]!
  expect((message as { urls: string[] }).urls).toHaveLength(KEEP_URL_LIMIT)
  top = new Response('', { headers: { [STORED_AT_HEADER]: '1000' } })
  ports[0]!.postMessage({ kept: KEEP_URL_LIMIT, failed: 0 })
  await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledTimes(2))
  const [last, remaining] = worker.postMessage.mock.calls[1]!
  expect(last).toMatchObject({ urls: [resources.at(-1)] })
  remaining[0]!.postMessage({ kept: 0, failed: 0 })
  expect(await result).toBe('unsupported')
  ports[0]!.close()
  remaining[0]!.close()
})

test.each(['pagehide', 'redundant'])(
  'F37-AC17: Given a pending batch, When %s ends its lifetime, Then a late acknowledgement cannot confirm the version',
  async (reason) => {
    const result = startFrame()
    await vi.advanceTimersByTimeAsync(0)
    if (reason === 'pagehide') page.dispatchEvent(new Event('pagehide'))
    else {
      worker.state = 'redundant'
      worker.dispatchEvent(new Event('statechange'))
    }
    const port = worker.postMessage.mock.calls[0]![1][0]!
    port.postMessage({ kept: 2, failed: 0 })
    expect(await result).toBe('unsupported')
    port.close()
  },
)

test('F37-AC17: Given no service worker support, When a frame is asked to store its version, Then no batch is sent', async () => {
  vi.stubGlobal('navigator', {})
  expect(await startFrame()).toBe('unsupported')
  expect(worker.postMessage).not.toHaveBeenCalled()
})

test('F37-AC17: Given registration never becomes ready, When the frame gives up waiting for activation, Then no save is reported', async () => {
  vi.stubGlobal('navigator', {
    serviceWorker: { register: async () => {}, ready: new Promise(() => {}) },
  })
  const result = startFrame()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(await result).toBe('unsupported')
  expect(worker.postMessage).not.toHaveBeenCalled()
})

test('F37-AC17: Given a worker that refuses the message, When the frame requests a write, Then the version is unsupported', async () => {
  worker.postMessage.mockImplementationOnce(() => {
    throw new DOMException('The worker stopped', 'InvalidStateError')
  })
  expect(await startFrame()).toBe('unsupported')
})

test('F37-AC17: Given a successful acknowledgement, When the top page is missing from the cache, Then the frame does not report a saved version', async () => {
  const result = startFrame()
  await vi.advanceTimersByTimeAsync(0)
  const port = worker.postMessage.mock.calls[0]![1][0]!
  port.postMessage({ kept: 2, failed: 0 })
  expect(await result).toBe('unsupported')
  port.close()
})

test('F37-AC1: Given a stored page and a missing subresource, When the worker reports its 404, Then the page can still be reopened', async () => {
  top = new Response('', { headers: { [STORED_AT_HEADER]: '1000' } })
  const result = startFrame()
  await vi.advanceTimersByTimeAsync(0)
  const [request, ports] = worker.postMessage.mock.calls[0]!
  expect(request).toMatchObject({ urls: [image] })
  ports[0]!.postMessage({ kept: 0, failed: 0, notFound: 1 })
  expect(await result).toBe('stored')
  ports[0]!.close()
})

test.each([-1, 1.5, 3, '1'])(
  'F37-AC17: Given an invalid number of 404 responses (%s), When the worker acknowledges a batch, Then it cannot confirm the version',
  async (notFound) => {
    const result = startFrame()
    await vi.advanceTimersByTimeAsync(0)
    top = new Response('', { headers: { [STORED_AT_HEADER]: '1000' } })
    const port = worker.postMessage.mock.calls[0]![1][0]!
    port.postMessage({ kept: 2 - Number(notFound), failed: 0, notFound })
    expect(await result).toBe('unsupported')
    port.close()
  },
)
