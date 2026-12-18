import { setExternalPublication } from '../external-slides/publication-store'
import { externalSharePath } from '../external-slides/share-path'
import { ownDocumentForPreview } from '../external-slides/viewer-store'
import { privateAccessPage } from '../site/private-page-routes'
import { Hono, type MiddlewareHandler } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { HTTPException } from 'hono/http-exception'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import { currentOwner, requireOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { recordPublished } from '../metrics/published-routes'
import { resolveDeck } from '../decks/store'
import { issueLaunch } from '../preview/store'
import { readHandle } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import { applyAuthorCommand, type AuthorResult } from './author'
import { readPublication } from './store'
import type { DeckPublication } from './state'
import type { AuthorCommand } from './transitions'

const revisionSchema = z.number().int().nonnegative()

/** The body of an author publication request. */
export const authorRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('publish'),
    deploymentId: z.uuid(),
    expectedRevision: revisionSchema,
  }),
  z.strictObject({
    action: z.literal('pause'),
    expectedRevision: revisionSchema,
  }),
  z.strictObject({
    action: z.literal('resume'),
    expectedRevision: revisionSchema,
  }),
])
export type AuthorRequest = z.infer<typeof authorRequestSchema>

export function commandOf(request: AuthorRequest): AuthorCommand {
  return request.action === 'publish'
    ? { kind: 'publish', deploymentId: request.deploymentId }
    : { kind: request.action }
}

const statusOf = {
  applied: 200,
  unchanged: 200,
  conflict: 409,
  not_paused: 409,
  not_publishable: 422,
  hidden: 409,
} as const

const messageOf = {
  conflict: 'Publication changed; review the current state and retry',
  not_paused: 'Deck is not paused',
  not_publishable: 'Deployment is not a ready deployment of this deck',
  hidden: 'The operator has hidden this deck; its publication cannot change',
} as const

function respond(result: Exclude<AuthorResult, { kind: 'not_found' }>) {
  const body =
    result.kind === 'applied' || result.kind === 'unchanged'
      ? { result: result.kind, publication: result.publication }
      : {
          error: messageOf[result.kind],
          code: result.kind,
          publication: result.publication,
        }
  return [body, statusOf[result.kind]] as const
}

const now = () => Math.floor(Date.now() / 1000)

/** Owner-only JSON API for a deck's publication. */
export const publicationApi = new Hono<{
  Bindings: Env
  Variables: { owner: Owner }
}>()

publicationApi.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  await next()
})

const deckPathSchema = z.object({ deck: z.string() })
const deckPublicationSchema = z.strictObject({
  publication: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('draft') }),
    z.strictObject({ kind: z.literal('public'), deploymentId: z.string() }),
    z.strictObject({
      kind: z.literal('paused'),
      resumeTo: z.string().nullable(),
    }),
  ]),
  revision: revisionSchema,
})

publicationApi.get(
  '/:deck/publication',
  defineHandler({
    param: deckPathSchema,
    response: z.strictObject({ publication: deckPublicationSchema }),
  })(requireOwner, async (c, { param }) => {
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    const publication =
      deck && (await readPublication(c.env.DB, deck.id, ownerUserId))
    if (!publication)
      throw new HTTPException(404, {
        res: c.json({ error: 'Deck not found' }, 404),
      })
    return { publication }
  }),
)

/**
 * The session cookie authorizes a publication change, so the request must
 * come from a page of the service itself, whatever type it is sent as.
 * `hono/csrf` looks at the origin only for the types a form can send, which
 * the JSON this API reads is not.
 */
const ownOrigin: MiddlewareHandler = async (c, next) => {
  if (!isOwnOrigin(c.req.header('origin'), c.req.url))
    return c.json(
      { error: 'Change publication from the service’s own pages' },
      403,
    )
  await next()
}

publicationApi.post(
  '/:deck/publication',
  defineHandler({
    param: deckPathSchema,
    response: z.strictObject({
      result: z.enum(['applied', 'unchanged']),
      publication: deckPublicationSchema,
    }),
  })(ownOrigin, requireOwner, async (c, { param }) => {
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    if (!deck)
      throw new HTTPException(404, {
        res: c.json({ error: 'Deck not found' }, 404),
      })
    const body = authorRequestSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success)
      throw new HTTPException(400, {
        res: c.json({ error: 'Invalid publication request' }, 400),
      })
    const result = await applyAuthorCommand(c.env.DB, {
      deckId: deck.id,
      ownerUserId,
      command: commandOf(body.data),
      expectedRevision: body.data.expectedRevision,
      now: now(),
    })
    if (result.kind === 'not_found')
      throw new HTTPException(404, {
        res: c.json({ error: 'Deck not found' }, 404),
      })
    if (result.kind === 'applied' && body.data.action === 'publish')
      await recordPublished(c, {
        deckId: deck.id,
        deploymentId: body.data.deploymentId,
        at: now(),
      })
    const [payload, status] = respond(result)
    if (payload.error !== undefined)
      throw new HTTPException(status, { res: c.json(payload, status) })
    return payload
  }),
)

const previewLaunchSchema = z.strictObject({ deploymentId: z.uuid() })

publicationApi.post(
  '/:deck/preview-launch',
  defineHandler({
    param: deckPathSchema,
    response: z.strictObject({ token: z.string().min(1) }),
  })(ownOrigin, requireOwner, async (c, { param }) => {
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    if (!deck)
      throw new HTTPException(404, {
        res: c.json({ error: 'Deck not found' }, 404),
      })
    const body = previewLaunchSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success)
      throw new HTTPException(400, {
        res: c.json({ error: 'Invalid preview launch request' }, 400),
      })
    const token = await issueLaunch(c.env.DB, {
      deckId: deck.id,
      deploymentId: body.data.deploymentId,
      ownerUserId,
      now: now(),
    })
    if (token === null)
      throw new HTTPException(404, {
        res: c.json({ error: 'Version not found' }, 404),
      })
    return { token }
  }),
)

/** The form version of an author request; browsers send strings. */
const formRequestSchema = z.preprocess((input) => {
  if (typeof input !== 'object' || input === null) return input
  const { expectedRevision, ...rest } = input as Record<string, unknown>
  return {
    ...rest,
    expectedRevision:
      typeof expectedRevision === 'string' && /^\d+$/.test(expectedRevision)
        ? Number(expectedRevision)
        : expectedRevision,
  }
}, authorRequestSchema)

/** Whether the version a form asked to publish is the public one now. */
const alreadyPublic = (state: DeckPublication, asked: AuthorRequest) =>
  asked.action === 'publish' &&
  state.publication.kind === 'public' &&
  state.publication.deploymentId === asked.deploymentId

async function externalFormResult(
  database: D1Database,
  deckId: string,
  owner: string,
  action: 'publish_external' | 'pause_external',
  expectedRevision: unknown,
) {
  if (typeof expectedRevision !== 'string' || !/^\d+$/.test(expectedRevision))
    return 'invalid'
  const revision = revisionSchema.safeParse(Number(expectedRevision))
  if (!revision.success) return 'invalid'
  return setExternalPublication(database, {
    deckId,
    owner,
    publish: action === 'publish_external',
    revision: revision.data,
    now: now(),
  })
}

/**
 * Where an external slide's form goes back to: the deck page, which says
 * what came of it, or the author's own viewer when its band published the
 * slide (F47-AC49). Null when the slide is gone.
 */
async function externalFormDestination(
  database: D1Database,
  form: Readonly<{
    deck: Readonly<{ id: string; slug: string }>
    owner: string
    action: 'publish_external' | 'pause_external'
    expectedRevision: unknown
    next: unknown
  }>,
) {
  const { deck, owner } = form
  const result = await externalFormResult(
    database,
    deck.id,
    owner,
    form.action,
    form.expectedRevision,
  )
  if (result === 'not_found') return null
  const done = result === 'applied' || result === 'unchanged'
  const shown =
    form.next === 'viewer' && done
      ? await ownDocumentForPreview(database, deck.id, owner)
      : null
  return shown
    ? externalSharePath(shown.handle, shown.key)
    : `/my/slides/${deck.slug}?result=${result}`
}

/** Management-page forms for a deck's publication. */
export const publicationForms = new Hono<{
  Bindings: Env
  Variables: { owner: Owner }
}>()

publicationForms.post(
  '/:deck/publication',
  defineHandler({ param: deckPathSchema })(csrf(), async (c, { param }) => {
    // A form posted after the owner session ended shows the sign-in page.
    const owner = await currentOwner(c)
    if (!owner) return privateAccessPage(c, 'sign-in')
    const deck = await resolveDeck(c.env.DB, owner.userId, param.deck)
    if (!deck) return c.text('Deck not found', 404)
    const { next, ...fields } = await c.req.parseBody()
    const back = (result: string) =>
      c.redirect(`/my/slides/${deck.slug}?result=${result}`, 303)
    if (
      fields.action === 'publish_external' ||
      fields.action === 'pause_external'
    ) {
      const destination = await externalFormDestination(c.env.DB, {
        deck,
        owner: owner.userId,
        action: fields.action,
        expectedRevision: fields.expectedRevision,
        next,
      })
      return destination
        ? c.redirect(destination, 303)
        : c.text('Deck not found', 404)
    }
    const body = formRequestSchema.safeParse(fields)
    if (!body.success) return back('invalid')
    const result = await applyAuthorCommand(c.env.DB, {
      deckId: deck.id,
      ownerUserId: owner.userId,
      command: commandOf(body.data),
      expectedRevision: body.data.expectedRevision,
      now: now(),
    })
    if (result.kind === 'not_found') return c.text('Deck not found', 404)
    if (result.kind === 'applied' && body.data.action === 'publish')
      await recordPublished(c, {
        deckId: deck.id,
        deploymentId: body.data.deploymentId,
        at: now(),
      })
    // The viewer's notice publishes from there and returns there when it worked,
    // or when the version it asked for is already public (a second press);
    // any other refusal is explained on the deck page.
    const done =
      result.kind === 'applied' ||
      result.kind === 'unchanged' ||
      (result.kind === 'conflict' &&
        alreadyPublic(result.publication, body.data))
    const handle =
      next === 'viewer' && done
        ? await readHandle(c.env.DB, owner.userId)
        : null
    return handle
      ? c.redirect(`/@${handle}/${deck.slug}`, 303)
      : back(result.kind)
  }),
)
