import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../../auth/owner-middleware'
import { createStickyNoteSchema } from '../../../../sticky-notes/note'
import { createStickyNote } from '../../../../sticky-notes/store'
import {
  deckPathSchema,
  createdNoteSchema,
  ownOrigin,
  jsonOnly,
  publicDeck,
  notFound,
  now,
  statusOf,
} from '../../../../sticky-notes/shared-routes'

// Trial of defineHandler (#1372): the request body and the response are
// checked against schemas. A body that fails gets Hono's 400 answer, and a
// response that fails becomes a 500 that the app's error handler logs.
// The path is only typed here; publicDeck checks it and answers 404 as before.
export default defineHandler({
  param: deckPathSchema,
  json: createStickyNoteSchema,
  response: createdNoteSchema,
})(requireOwner, ownOrigin, jsonOnly, async (c, { param, json }) => {
  const deck = await publicDeck(c.env.DB, param)
  if (!deck) throw new HTTPException(404, { res: c.json(notFound, 404) })
  const id = crypto.randomUUID()
  const note = await createStickyNote(c.env.DB, {
    id,
    userId: c.get('owner').userId,
    deck,
    input: json,
    now: now(),
  })
  c.status(note.id === id ? 201 : statusOf(note, json.note))
  return { note }
})
