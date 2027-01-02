import type { Context, MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import { stickyNoteViewSchema, type StickyNoteView } from './note'
import { NOTES_PER_SLIDES } from './note-rules'
import type { Stuck } from './store'

export const ownOrigin: MiddlewareHandler = async (c, next) => {
  if (!isOwnOrigin(c.req.header('origin'), c.req.url))
    return c.json(
      { error: 'Change sticky notes from the service’s own pages' },
      403,
    )
  await next()
}

export const jsonOnly: MiddlewareHandler = async (c, next) => {
  if (
    c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return c.json({ error: 'Send the note as application/json' }, 415)
  await next()
}

export async function publicDeck(
  db: D1Database,
  params: { handle: string; slug: string },
) {
  const handle = handleSchema.safeParse(params.handle)
  const slug = deckSlugSchema.safeParse(params.slug)
  if (!handle.success || !slug.success) return null
  const shared = await readSharedDeployment(db, handle.data, slug.data)
  return (
    shared && {
      deckId: shared.deckId,
      slug: slug.data,
      title: shared.title ?? slug.data,
      authorHandle: handle.data,
    }
  )
}

export const notFound = { error: 'Not found' }

export const invalid = { error: 'Invalid sticky note request' }

const full = {
  error: `No more than ${NOTES_PER_SLIDES} notes on the same slides`,
}

/**
 * A memo that was written on another page of the reader stays, and comes back, for both
 * to be seen (F48-AC144). To send the same twice is no such thing: an answer may be lost.
 */
export const statusOf = (note: StickyNoteView, memo: string | undefined) =>
  memo === undefined || note.note === memo ? 200 : 409

/** Tells the page what came of sticking a note, unless there was no room for it. */
export function answerStuck(c: Context, stuck: Stuck, memo: string) {
  if (stuck.kind === 'full')
    throw new HTTPException(422, { res: c.json(full, 422) })
  c.status(stuck.kind === 'new' ? 201 : statusOf(stuck.note, memo))
  return { note: stuck.note }
}

export const now = () => Math.floor(Date.now() / 1000)

export const deckPathSchema = z.object({ handle: z.string(), slug: z.string() })

export const createdNoteSchema = z.strictObject({ note: stickyNoteViewSchema })

export const notesSchema = z.strictObject({
  notes: z.array(stickyNoteViewSchema),
})

export const notePathSchema = z.object({ id: z.string() })
