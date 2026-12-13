import { contentBaseOf } from '../preview/config'
import { filterNotes, parseListQuery } from '../sticky-notes/list'
import { listStickyNotesOfUser } from '../sticky-notes/list-store'
import type { GetPayload } from './object-tools'
import {
  decodeNoteCursor,
  notesPage,
  stickyNoteView,
} from './sticky-notes-page'
import { toolError, toolResult } from './tools'

export async function getStickyNotes(
  { env, ownerUserId }: { env: Env; ownerUserId: string },
  args: Extract<GetPayload, { object: 'sticky_notes' }>,
) {
  const cursor =
    args.cursor === undefined ? null : decodeNoteCursor(args.cursor)
  if (args.cursor !== undefined && !cursor)
    return toolError(
      'invalid_cursor',
      'Call get with object "sticky_notes" again without a cursor.',
    )
  const origin = env.PUBLIC_ORIGIN
  const rows = await listStickyNotesOfUser(
    env.DB,
    ownerUserId,
    origin,
    contentBaseOf(env),
  )
  const query = parseListQuery({ color: args.color, q: args.words })
  const { notes, nextCursor } = notesPage(filterNotes(rows, query), cursor)
  return toolResult({
    stickyNotes: notes.map((row) => stickyNoteView(origin, row)),
    nextCursor,
    next: nextCursor
      ? 'Pass nextCursor as cursor with the same filters.'
      : 'All matching sticky notes have been returned.',
  })
}
