import { routeOf } from '@/zero/shared'
import { noteOnPage, readViewerNotes } from './viewer-list'
import { createMemoBody, viewerNotesUrl } from './viewer-note'
import { savedNoteId, type nextSave } from './end-card'

type Write = Extract<ReturnType<typeof nextSave>, { kind: 'create' | 'update' }>

export async function writeCardMemo(
  endpoint: string,
  action: Write,
  fetchImpl: typeof fetch = fetch,
  externalKey?: string,
  options?: Pick<RequestInit, 'keepalive'>,
) {
  const creating = action.kind === 'create'
  try {
    const response = await fetchImpl(
      creating
        ? endpoint
        : routeOf('PATCH /api/sticky-notes/:id', { params: { id: action.id } }),
      {
        ...options,
        method: creating ? 'POST' : 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action.kind === 'create'
            ? createMemoBody(action.body, externalKey)
            : action.body,
        ),
      },
    )
    if (response.status === 401) return { kind: 'login' } as const
    if (response.status === 403) return { kind: 'forbidden' } as const
    if (!creating && response.status === 404) return { kind: 'gone' } as const
    const id = response.ok ? savedNoteId(await response.json()) : null
    if (id) return { kind: 'saved', id } as const
  } catch {
    // A failed request leaves the draft available for another edit or blur.
  }
  return { kind: 'failed' } as const
}

export async function loadCardMemo(
  endpoint: string,
  page: number | null,
  key?: string,
  fetchImpl: typeof fetch = fetch,
) {
  try {
    const response = await fetchImpl(viewerNotesUrl(endpoint, key), {
      credentials: 'same-origin',
    })
    if (response.status === 401) return { kind: 'login' } as const
    if (response.ok) {
      const notes = readViewerNotes(await response.json(), Boolean(key))
      return { kind: 'loaded', note: noteOnPage(notes, page) } as const
    }
  } catch {
    // Invalid list responses leave the memo read-only, just like network failures.
  }
  return { kind: 'failed' } as const
}
