import { expect, test, vi } from 'vitest'
import { writeCardMemo } from './end-card-client'

const create = {
  kind: 'create',
  body: { note: 'hello', color: 'red', page: 2 },
} as const
const update = { kind: 'update', id: 'a/b', body: { note: '' } } as const

test.each([
  [create, '/notes', 'POST'],
  [update, '/api/sticky-notes/a%2Fb', 'PATCH'],
] as const)(
  'F48-AC36: Given %j, when saved, then the writer sends the memo and reads the returned id',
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
  'F48-AC36/42: Given %j, when HTTP %i returns %j, then the outcome is %s',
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

test('F48-AC36: Given a network failure, when writing, then the outcome is failed', async () => {
  expect(
    await writeCardMemo(
      '/notes',
      create,
      vi.fn().mockRejectedValue(new Error('offline')),
    ),
  ).toEqual({ kind: 'failed' })
})
