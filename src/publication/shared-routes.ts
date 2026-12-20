import { routeOf } from '@/zero/shared'
import { setExternalPublication } from '../external-slides/publication-store'
import { externalSharePath } from '../external-slides/share-path'
import { ownDocumentForPreview } from '../external-slides/viewer-store'
import type { MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { isOwnOrigin } from '../uploads/start-request'
import type { AuthorResult } from './author'
import type { DeckPublication } from './state'
import type { AuthorCommand } from './transitions'

export const revisionSchema = z.number().int().nonnegative()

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

export const statusOf = {
  applied: 200,
  unchanged: 200,
  conflict: 409,
  not_paused: 409,
  not_publishable: 422,
  hidden: 409,
} as const

export const messageOf = {
  conflict: 'Publication changed; review the current state and retry',
  not_paused: 'Deck is not paused',
  not_publishable: 'Deployment is not a ready deployment of this deck',
  hidden: 'The operator has hidden this deck; its publication cannot change',
} as const

export function respond(result: Exclude<AuthorResult, { kind: 'not_found' }>) {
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

export const now = () => Math.floor(Date.now() / 1000)

export const deckPathSchema = z.object({ deck: z.string() })

export const deckPublicationSchema = z.strictObject({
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

/**
 * The session cookie authorizes a publication change, so the request must
 * come from a page of the service itself, whatever type it is sent as.
 * `hono/csrf` looks at the origin only for the types a form can send, which
 * the JSON this API reads is not.
 */
export const ownOrigin: MiddlewareHandler = async (c, next) => {
  if (!isOwnOrigin(c.req.header('origin'), c.req.url))
    return c.json(
      { error: 'Change publication from the service’s own pages' },
      403,
    )
  await next()
}

export const previewLaunchSchema = z.strictObject({ deploymentId: z.uuid() })

/** The form version of an author request; browsers send strings. */
export const formRequestSchema = z.preprocess((input) => {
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
export const alreadyPublic = (state: DeckPublication, asked: AuthorRequest) =>
  asked.action === 'publish' &&
  state.publication.kind === 'public' &&
  state.publication.deploymentId === asked.deploymentId

export async function externalFormResult(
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
export async function externalFormDestination(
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
    : routeOf('GET /my/slides/:deck', {
        params: { deck: deck.slug },
        query: { result },
      })
}
