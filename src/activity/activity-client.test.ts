import { afterEach, expect, test, vi } from 'vitest'
import { goOnFrom, loadDays, rememberDays, saveMark } from './activity-client'
import { parseActivityQuery } from './query'

afterEach(() => vi.unstubAllGlobals())
const answering = (answer: () => Response | Promise<Response>) => {
  const fetched = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    answer(),
  )
  vi.stubGlobal('fetch', fetched)
  return fetched
}

test('F54-AC10: Given a note, When its marker is drawn, Then the note is told so by a request that outlives the page', async () => {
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
  'F54-AC10: Given that %s, When a marker is drawn, Then it is known that it was not saved',
  async (_, answer) => {
    answering(answer)
    expect(await saveMark('a', false)).toBe(false)
  },
)

test('F54-AC13: Given a narrowed page, When more days are asked for, Then they are of the same query, after the last one', async () => {
  const more = { days: [], next: null }
  const fetched = answering(() => Response.json(more))
  const query = parseActivityQuery({ kind: 'notes', q: '猫', days: '20' })
  expect(await loadDays(query, '2026-12-01')).toEqual(more)
  const url = new URL(
    String(fetched.mock.calls[0]![0]),
    'https://slide.example',
  )
  expect(url.pathname).toBe('/api/activity/days')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    kind: 'notes',
    q: '猫',
    after: '2026-12-01',
  })
  answering(() => new Response(null, { status: 500 }))
  await expect(loadDays(query, '2026-12-01')).rejects.toThrow('500')
})

test('F54-AC12: Given more days on the page, When they are remembered, Then the address says how many, unless the reader has gone on', () => {
  const replaceState = vi.fn()
  const go = (pathname: string) => {
    vi.stubGlobal('location', { pathname })
    vi.stubGlobal('history', { state: { kept: 1 }, replaceState })
  }
  const query = { ...parseActivityQuery({ kind: 'notes' }), days: 20 }
  const list = { isConnected: true } as Element
  go('/my/activity')
  rememberDays(query, list)
  expect(replaceState).toHaveBeenLastCalledWith(
    { kept: 1 },
    '',
    '/my/activity?kind=notes&days=20',
  )
  rememberDays(query, undefined)
  rememberDays(query, { isConnected: false } as Element)
  go('/@alice/talk')
  rememberDays(query, list)
  expect(replaceState).toHaveBeenCalledTimes(1)
  go('/my/activity')
  replaceState.mockImplementation(() => {
    throw new DOMException('too often')
  })
  expect(() => rememberDays(query, list)).not.toThrow()
})

test.each([
  ['the day itself', [1, 1, 1], 1, 1],
  ['the next one', [1, 0, 1], 1, 2],
  ['the one after a day that went before it', [1, 0, 0, 1], 1, 3],
  ['the one before, where none is after it', [1, 0, 0], 2, 0],
  ['nowhere, where no day is left', [0, 0], 1, null],
])(
  'F54-AC14: Given days of which some are seen, When a note is taken away, Then one goes on from %s: %j',
  (_, seen, from, to) => {
    const focused: number[] = []
    const days = seen.map((isSeen, n) => ({
      getClientRects: () => (isSeen ? [{}] : []),
      querySelector: () => ({ focus: () => focused.push(n) }),
      get nextElementSibling() {
        return days[n + 1] ?? null
      },
      get previousElementSibling(): unknown {
        return days[n - 1] ?? null
      },
    })) as unknown as (Element & { focused: number })[]
    goOnFrom(days[from])
    expect(focused).toEqual(to === null ? [] : [to])
  },
)
