import { afterEach, expect, test, vi } from 'vitest'
import { saveMark } from './mark-client'

afterEach(() => vi.unstubAllGlobals())
const answering = (answer: () => Response | Promise<Response>) => {
  const fetched = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    answer(),
  )
  vi.stubGlobal('fetch', fetched)
  return fetched
}

test('F48-AC120, F54-AC22: Given a note, When its marker is drawn, Then the note is told so by a request that outlives the page', async () => {
  const fetched = answering(() => Response.json({ note: {} }))
  expect(await saveMark('a b', true)).toBe(true)
  const [url, init] = fetched.mock.calls[0]!
  expect(url).toBe('/api/sticky-notes/a%20b')
  expect(init).toMatchObject({
    method: 'PATCH',
    body: '{"marked":true}',
    keepalive: true,
  })
})

test.each([
  ['the note is gone', () => new Response(null, { status: 404 })],
  ['nobody is signed in', () => new Response(null, { status: 401 })],
  ['the network fails', () => Promise.reject(new TypeError('offline'))],
])(
  'F48-AC120, F54-AC22: Given that %s, When a marker is drawn, Then it is known that it was not saved',
  async (_, answer) => {
    answering(answer)
    expect(await saveMark('a', false)).toBe(false)
  },
)
