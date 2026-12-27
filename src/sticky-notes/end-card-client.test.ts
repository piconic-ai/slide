import { expect, test, vi } from 'vitest'
import { loadCardMemo, writeCardMemo } from './end-card-client'

const create = {
  kind: 'create',
  body: { note: 'hello', color: 'red', page: 2 },
} as const
const update = { kind: 'update', id: 'a/b', body: { note: '' } } as const

test.each([
  [create, '/notes', 'POST'],
  [update, '/api/sticky-notes/a%2Fb', 'PATCH'],
] as const)(
  'F48-AC66: Given %j, when saved, then the writer sends the memo and reads the returned id',
  async (action, path, method) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ note: { id: 'one' } }))
    expect(await writeCardMemo('/notes', action, request)).toEqual({
      kind: 'saved',
      id: 'one',
    })
    expect(request).toHaveBeenCalledWith(path, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action.body),
    })
  },
)

test.each([
  [create, 401, '', 'login'],
  [update, 403, '', 'forbidden'],
  [update, 404, '', 'gone'],
  [create, 404, '', 'failed'],
  [update, 503, '', 'failed'],
  [create, 200, 'not JSON', 'failed'],
  [update, 200, '{"note":{"id":1}}', 'failed'],
] as const)(
  'F48-AC66/42: Given %j, when HTTP %i returns %j, then the outcome is %s',
  async (action, status, body, kind) => {
    expect(
      await writeCardMemo(
        '/notes',
        action,
        async () => new Response(body, { status }),
      ),
    ).toEqual({ kind })
  },
)

test('F48-AC66: Given a network failure, when writing, then the outcome is failed', async () => {
  expect(
    await writeCardMemo(
      '/notes',
      create,
      vi.fn().mockRejectedValue(new Error('offline')),
    ),
  ).toEqual({ kind: 'failed' })
})

const memo = {
  id: 'one',
  note: 'hello',
  color: 'green',
  marked: false,
  createdAt: 123,
}
const deckNote = { ...memo, kind: 'deck', page: 2 }
test.each([
  [2, deckNote],
  [1, null],
] as const)(
  'F48-AC4: Given a deck note on page 2, when loading page %i, then only its own memo is returned',
  async (page, note) => {
    const request = async () => Response.json({ notes: [deckNote] })
    expect(await loadCardMemo('/notes', page, undefined, request)).toEqual({
      kind: 'loaded',
      note,
    })
  },
)

test('F48-AC14: Given an external key, when loading its memo, then a same-origin GET finds the page-less note', async () => {
  const key = 'example.org/talk?a=b&c=d'
  const note = { ...memo, kind: 'external' }
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ notes: [note] }),
  )
  expect(await loadCardMemo('/notes', null, key, request)).toEqual({
    kind: 'loaded',
    note: { ...note, page: null },
  })
  expect(request).toHaveBeenCalledWith(
    '/notes?key=' + encodeURIComponent(key),
    { credentials: 'same-origin' },
  )
})

test.each([
  [401, null, 'login'],
  [503, null, 'failed'],
  [200, { notes: [{}] }, 'failed'],
  [200, 'x', 'failed'],
] as const)(
  'F48-AC4: Given HTTP %i with body %j, when loading a deck memo, then the outcome is %s',
  async (status, body, kind) => {
    expect(
      await loadCardMemo('/notes', 1, undefined, async () =>
        Response.json(body, { status }),
      ),
    ).toEqual({ kind })
  },
)

test('F48-AC4: Given a network failure, when loading a deck memo, then the outcome is failed', async () => {
  expect(
    await loadCardMemo(
      '/notes',
      1,
      undefined,
      vi.fn().mockRejectedValue(new Error('offline')),
    ),
  ).toEqual({ kind: 'failed' })
})
