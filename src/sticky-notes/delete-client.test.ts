import { expect, test, vi } from 'vitest'
import { deleteStickyNote } from './delete-client'

test.each([
  [204, 'deleted', true],
  [404, 'gone', false],
  [200, 'failed', undefined],
  [500, 'failed', true],
] as const)(
  'Given HTTP %i, when deleting a note, then the result is %s and keepalive is %s',
  async (status, result, keepalive) => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status }))
    expect(await deleteStickyNote('a/b ?', { fetchImpl, keepalive })).toBe(
      result,
    )
    expect(fetchImpl).toHaveBeenCalledWith('/api/sticky-notes/a%2Fb%20%3F', {
      method: 'DELETE',
      credentials: 'same-origin',
      keepalive,
    })
  },
)
test('Given a network error, when deleting, then the result is failed', async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockRejectedValue(new Error('offline'))
  expect(await deleteStickyNote('a', { fetchImpl })).toBe('failed')
})
