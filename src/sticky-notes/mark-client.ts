import { routeOf } from '@/zero/shared'

/** Draws the marker over a note, or takes it away (F48-AC120), and says whether it did. */
export async function saveMark(id: string, marked: boolean) {
  try {
    const response = await fetch(
      routeOf('PATCH /api/sticky-notes/:id', { params: { id } }),
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marked }),
        // It arrives even when the page is left before the answer.
        keepalive: true,
      },
    )
    return response.ok
  } catch {
    return false
  }
}
