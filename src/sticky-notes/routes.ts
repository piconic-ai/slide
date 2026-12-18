import { externalNoteDocument } from './external-store'
import { Hono, type MiddlewareHandler } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { requireOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import {
  createStickyNoteSchema,
  externalStickyNoteSchema,
  stickyNoteViewSchema,
  updateStickyNoteSchema,
} from './note'
import {
  createStickyNote,
  createExternalNote,
  listExternalNotes,
  listStickyNotesOfDeck,
  removeStickyNote,
  updateStickyNote,
} from './store'

export const stickyNoteRoutes = new Hono<{
  Bindings: Env
  Variables: { owner: Owner }
}>()

const ownOrigin: MiddlewareHandler = async (c, next) => {
  if (!isOwnOrigin(c.req.header('origin'), c.req.url))
    return c.json(
      { error: 'Change sticky notes from the service’s own pages' },
      403,
    )
  await next()
}

const jsonOnly: MiddlewareHandler = async (c, next) => {
  if (
    c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return c.json({ error: 'Send the note as application/json' }, 415)
  await next()
}

async function publicDeck(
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

const notFound = { error: 'Not found' }
const invalid = { error: 'Invalid sticky note request' }
const now = () => Math.floor(Date.now() / 1000)

const deckPathSchema = z.object({ handle: z.string(), slug: z.string() })
const createdNoteSchema = z.strictObject({ note: stickyNoteViewSchema })
const notesSchema = z.strictObject({ notes: z.array(stickyNoteViewSchema) })
const notePathSchema = z.object({ id: z.string() })

stickyNoteRoutes.get(
  '/external',
  defineHandler({ response: notesSchema })(requireOwner, async (c) => {
    const userId = c.get('owner').userId
    const doc = await externalNoteDocument(
      c.env.DB,
      c.req.query('key') ?? '',
      c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
      userId,
    )
    if (doc.kind !== 'readable')
      throw new HTTPException(404, { res: c.json(notFound, 404) })
    return { notes: await listExternalNotes(c.env.DB, userId, doc.url) }
  }),
)
stickyNoteRoutes.post(
  '/external',
  defineHandler({ response: createdNoteSchema })(
    requireOwner,
    ownOrigin,
    jsonOnly,
    async (c) => {
      const body = externalStickyNoteSchema.safeParse(
        await c.req.json().catch(() => null),
      )
      if (!body.success)
        throw new HTTPException(400, { res: c.json(invalid, 400) })
      const userId = c.get('owner').userId
      const doc = await externalNoteDocument(
        c.env.DB,
        body.data.key,
        c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
        userId,
      )
      if (doc.kind !== 'readable')
        throw new HTTPException(404, { res: c.json(notFound, 404) })
      const id = crypto.randomUUID()
      const note = await createExternalNote(
        c.env.DB,
        userId,
        id,
        doc,
        body.data,
        now(),
      )
      c.status(note.id === id ? 201 : 200)
      return { note }
    },
  ),
)

stickyNoteRoutes.get(
  '/:handle/:slug',
  defineHandler({ param: deckPathSchema, response: notesSchema })(
    requireOwner,
    async (c, { param }) => {
      const deck = await publicDeck(c.env.DB, param)
      if (!deck) throw new HTTPException(404, { res: c.json(notFound, 404) })
      const notes = await listStickyNotesOfDeck(c.env.DB, {
        userId: c.get('owner').userId,
        deckId: deck.deckId,
      })
      return { notes }
    },
  ),
)

// Trial of defineHandler (#1372): the request body and the response are
// checked against schemas. A body that fails gets Hono's 400 answer, and a
// response that fails becomes a 500 that the app's error handler logs.
// The path is only typed here; publicDeck checks it and answers 404 as before.
stickyNoteRoutes.post(
  '/:handle/:slug',
  defineHandler({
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
    c.status(note.id === id ? 201 : 200)
    return { note }
  }),
)

stickyNoteRoutes.patch(
  '/:id',
  defineHandler({ param: notePathSchema, response: createdNoteSchema })(
    requireOwner,
    ownOrigin,
    jsonOnly,
    async (c, { param }) => {
      const body = updateStickyNoteSchema.safeParse(
        await c.req.json().catch(() => null),
      )
      if (!body.success)
        throw new HTTPException(400, { res: c.json(invalid, 400) })
      const note = await updateStickyNote(c.env.DB, {
        userId: c.get('owner').userId,
        id: param.id,
        patch: body.data,
        now: now(),
      })
      if (!note) throw new HTTPException(404, { res: c.json(notFound, 404) })
      return { note }
    },
  ),
)

stickyNoteRoutes.delete(
  '/:id',
  defineHandler({ param: notePathSchema })(
    requireOwner,
    ownOrigin,
    async (c, { param }) => {
      const removed = await removeStickyNote(c.env.DB, {
        userId: c.get('owner').userId,
        id: param.id,
      })
      if (!removed) throw new HTTPException(404, { res: c.json(notFound, 404) })
      return c.body(null, 204)
    },
  ),
)
