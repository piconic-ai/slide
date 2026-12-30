import { expect, test } from 'vitest'
import { serveHttp } from './test-http-server'

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

test('Given an answer whose body is still being read, When the server is closed, Then it waits until that is done', async () => {
  const begun = signal()
  const goOn = signal()
  const order: string[] = []
  const http = await serveHttp(
    () =>
      new Response(
        new ReadableStream({
          async pull(body) {
            begun.resolve()
            await goOn.promise
            order.push('read')
            body.close()
          },
        }),
      ),
  )
  const reader = expect(fetch(http.origin)).rejects.toThrow()
  await begun.promise
  const closing = http.close().then(() => order.push('closed'))
  await reader
  goOn.resolve()
  await closing
  expect(order).toEqual(['read', 'closed'])
})

test('Given an answer that fails while somebody waits for it, When it is asked for, Then they get the reason, and closing the server tells it too', async () => {
  const error = new Error('answer failed')
  const http = await serveHttp(() => {
    throw error
  })
  try {
    const response = await fetch(http.origin)
    expect(response.status).toBe(500)
    expect(await response.text()).toBe(error.message)
  } finally {
    await expect(http.close()).rejects.toBe(error)
  }
})

test('Given an answer that fails after its reader has gone, When the server is closed, Then nothing is told', async () => {
  const started = signal()
  const fail = signal()
  const http = await serveHttp(async () => {
    started.resolve()
    await fail.promise
    throw new Error('reader gone')
  })
  const reader = expect(fetch(http.origin)).rejects.toThrow()
  await started.promise
  const closing = http.close()
  await reader
  fail.resolve()
  await expect(closing).resolves.toBeUndefined()
})

test('Given null for an answer, When it is asked for, Then the connection breaks', async () => {
  const http = await serveHttp(() => null)
  try {
    await expect(fetch(http.origin)).rejects.toThrow()
  } finally {
    await http.close()
  }
})
