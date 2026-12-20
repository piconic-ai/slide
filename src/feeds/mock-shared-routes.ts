import type { FeedTransport } from './luma-client'
import { mockAnswer, type MockAnswer } from './mock-feed'

/** The path the local feed answers on, for curl. */
export const MOCK_FEED_BASE = '/__mock/luma'

export const waitOrAbort = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    })
  })

export async function responseOf(answer: MockAnswer, signal: AbortSignal) {
  switch (answer.kind) {
    case 'fixed':
      return new Response(answer.body, {
        status: answer.status,
        headers: answer.headers,
      })
    case 'large': {
      let left = answer.bytes
      const chunk = new Uint8Array(64 * 1024).fill(0x41)
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (left <= 0) return controller.close()
            const part = chunk.subarray(0, Math.min(left, chunk.length))
            left -= part.length
            controller.enqueue(part)
          },
        }),
        { headers: { 'Content-Type': 'text/calendar' } },
      )
    }
    case 'slow':
      await waitOrAbort(answer.ms, signal)
      return new Response(answer.body, {
        headers: { 'Content-Type': 'text/calendar' },
      })
  }
}

/** Answers one request for a feed the way the local feed does. */
export async function answerFeed(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const headers = request.headers
  // The log is the record of what reached "Luma": who asked, and with
  // which validators.
  console.log(
    JSON.stringify({
      event: 'luma_mock_request',
      id: url.searchParams.get('id'),
      userAgent: headers.get('User-Agent'),
      ifNoneMatch: headers.get('If-None-Match'),
      ifModifiedSince: headers.get('If-Modified-Since'),
    }),
  )
  return responseOf(
    mockAnswer(url.searchParams.get('id') ?? '', {
      ifNoneMatch: headers.get('If-None-Match'),
      ifModifiedSince: headers.get('If-Modified-Since'),
    }),
    request.signal,
  )
}

/**
 * Sends the reader's requests to the local feed instead of Luma. The
 * reader checked the address already; only its query is used.
 */
export const mockTransport: FeedTransport = (request) => answerFeed(request)
