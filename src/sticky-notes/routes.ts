import { Hono, type MiddlewareHandler } from 'hono'
import { requireOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import { createStickyNoteSchema, updateStickyNoteSchema } from './note'
import {
  createStickyNote,
  listStickyNotesOfDeck,
  removeStickyNote,
  updateStickyNote,
} from './store'

export const stickyNoteRoutes = new Hono<{
  Bindings: Env
  Variables: { owner: Owner }
}>()

stickyNoteRoutes.use('*', requireOwner)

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

stickyNoteRoutes.get('/:handle/:slug', async (c) => {
  const deck = await publicDeck(c.env.DB, c.req.param())
  if (!deck) return c.json(notFound, 404)
  const notes = await listStickyNotesOfDeck(c.env.DB, {
    userId: c.get('owner').userId,
    deckId: deck.deckId,
  })
  return c.json({ notes })
})

stickyNoteRoutes.post('/:handle/:slug', ownOrigin, jsonOnly, async (c) => {
  const body = createStickyNoteSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success) return c.json(invalid, 400)
  const deck = await publicDeck(c.env.DB, c.req.param())
  if (!deck) return c.json(notFound, 404)
  const note = await createStickyNote(c.env.DB, {
    id: crypto.randomUUID(),
    userId: c.get('owner').userId,
    deck,
    input: body.data,
    now: now(),
  })
  return c.json({ note }, 201)
})

stickyNoteRoutes.patch('/:id', ownOrigin, jsonOnly, async (c) => {
  const body = updateStickyNoteSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success) return c.json(invalid, 400)
  const note = await updateStickyNote(c.env.DB, {
    userId: c.get('owner').userId,
    id: c.req.param('id'),
    patch: body.data,
    now: now(),
  })
  return note ? c.json({ note }) : c.json(notFound, 404)
})

stickyNoteRoutes.delete('/:id', ownOrigin, async (c) => {
  const removed = await removeStickyNote(c.env.DB, {
    userId: c.get('owner').userId,
    id: c.req.param('id'),
  })
  return removed ? c.body(null, 204) : c.json(notFound, 404)
})
