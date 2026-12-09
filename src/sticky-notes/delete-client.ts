import type { DeleteResult } from './pending-delete'

export async function deleteStickyNote(
  id: string,
  {
    keepalive,
    fetchImpl = fetch,
  }: { keepalive?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<DeleteResult> {
  try {
    const response = await fetchImpl(
      '/api/sticky-notes/' + encodeURIComponent(id),
      {
        method: 'DELETE',
        credentials: 'same-origin',
        keepalive,
      },
    )
    if (response.status === 204) return 'deleted'
    if (response.status === 404) return 'gone'
  } catch {
    // A network failure leaves the note available for restoration.
  }
  return 'failed'
}
